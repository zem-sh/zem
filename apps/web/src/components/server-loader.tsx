import { useCallback, useEffect, useRef, useState } from 'react'
import { bootMark, bootSpan } from '@/lib/boot-log'
import { useConnectionStore, loadFocus, loadFocusIntoStore, setupAutoSave } from '@/store/connection-store'
import { registerServerCredentials, unregisterServerCredentials, setBaseUrl, setCurrentUserUuid, setDefaultServerId, getDefaultServerId, authHeaders, apiBaseUrl } from '@/lib/api-client'
import { useSettingsStore } from '@/store/settings-store'
import { useToast } from '@/components/toast-provider'

interface ServerLoaderProps {
  children: React.ReactNode
  /** Run server-dependent bootstrap after the API base URL and identity are set. */
  onServerReady?: (server: import('@/store/connection-store').ServerConfig) => Promise<boolean>
}

/** Why a connection did not come up, so the UI can say something instead of
 *  rendering a blank page. */
export interface ConnectFailure {
  reason: 'unreachable' | 'unauthorized' | 'forbidden' | 'outdated' | 'error'
  detail: string
  address: string
}

function isLocalAddress(address: string): boolean {
  try {
    const host = new URL(address).hostname
    return host === '127.0.0.1' || host === 'localhost' || host === '::1'
  } catch {
    return address.includes('127.0.0.1') || address.includes('localhost')
  }
}

/**
 * `detail` never repeats the address: the banner already shows it, and
 * "http://host — Could not reach http://host" says the same thing twice.
 */
function describeFailure(status: number, address: string): ConnectFailure {
  if (status === 401) {
    return {
      reason: 'unauthorized',
      address,
      detail: isLocalAddress(address)
        ? 'The server did not recognise this machine. Check the port, and that this is a zem server.'
        : 'Needs a pairing code. Run `zem pair` on the server, then reconnect.',
    }
  }
  if (status === 403) {
    return {
      reason: 'forbidden',
      address,
      detail: 'The server refused this page. Either this browser origin is not allowed, or your tailnet login has not been approved.',
    }
  }
  if (status === 421) {
    return { reason: 'forbidden', address, detail: 'The server is not configured to answer at this address.' }
  }
  if (status === 404) {
    // `/api/auth/whoami` is new; a server without it predates the rebuild.
    return {
      reason: 'outdated',
      address,
      detail: 'This server is older than the client. Rebuild and restart it (`cargo build -p zem`).',
    }
  }
  return { reason: 'error', address, detail: `The server responded with ${status}.` }
}

/**
 * Handles server health checks, focus restoration, and auto-save setup.
 * Renders nothing until the focused server connection is ready.
 */
export function ServerLoader({ children, onServerReady }: ServerLoaderProps) {
  const [ready, setReady] = useState(false)
  const activeServerId = useConnectionStore(s => s.activeServerId)
  const activeServer = useConnectionStore(s => s.getActiveServer())
  const { showToast, dismissToast } = useToast()

  /**
   * Reveal the app. The overlay starts fading in the same commit that renders
   * the shell, so the fade runs while that first render keeps the main thread
   * busy — waiting for the render to finish and only then starting a fade put
   * the overlay's whole tail after the work it is meant to cover.
   */
  const reveal = useCallback(() => {
    bootMark('server-loader: reveal — overlay starts fading')
    useSettingsStore.getState().hideLoader()
    setReady(true)
  }, [])

  // One connect-failure toast at a time. Switching servers, or a retry that
  // finally succeeds, must not leave the previous explanation on screen, and the
  // toast stack appends by id rather than replacing — so the old one is cleared
  // explicitly.
  const failureToastId = useRef<string | null>(null)
  const reportFailure = useCallback(
    (failure: ConnectFailure) => {
      bootMark('server-loader: connect failed', `${failure.reason} — ${failure.detail}`)
      if (failureToastId.current) dismissToast(failureToastId.current)
      failureToastId.current = showToast({
        title: `Cannot connect to ${failure.address}`,
        description: failure.detail,
        status: 'error',
        // Longer than the 4s default: this is the reason the app looks empty,
        // and it needs to be readable while the user decides what to do.
        duration: 10_000,
      })
    },
    [showToast, dismissToast],
  )

  useEffect(() => {
    let cancelled = false
    let cleanup: (() => void) | undefined
    // A retry, or a switch to a working server, supersedes whatever the last
    // attempt said.
    if (failureToastId.current) {
      dismissToast(failureToastId.current)
      failureToastId.current = null
    }
    void (async () => {
      const selectedServer = useConnectionStore.getState().getActiveServer()
      bootMark('server-loader: connect', selectedServer?.address ?? 'no server selected')
      if (!selectedServer) {
        if (!cancelled) reveal()
        return
      }

      // From this point the old shell (if any) is not valid for the server
      // being connected. Keep it hidden behind the loader until the connection,
      // pane catalog and focus have all been restored.
      if (!cancelled) {
        setReady(false)
        useSettingsStore.getState().showLoader()
      }

      // Check the server and ask who we are in one round trip. There is no
      // configured identity: a local server answers as the owner, a tailnet or
      // token connection answers as whatever was approved for it.
      // One retry before calling the server unreachable: a host that is busy
      // restarting an addon, or a socket the page's own reload reset, answers
      // the second time. Reporting "is the server running?" for that would send
      // the user looking for a server that is up.
      const fetchWhoami = async (): Promise<Response> => {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), 5000)
        try {
          return await fetch(`${apiBaseUrl(selectedServer.address)}/api/auth/whoami`, {
            method: 'GET',
            headers: {
              'Content-Type': 'application/json',
              ...authHeaders(selectedServer.id),
            },
            signal: controller.signal,
          })
        } finally {
          clearTimeout(timeout)
        }
      }

      let res: Response
      try {
        const endWhoami = bootSpan('server-loader: whoami')
        res = await fetchWhoami()
        endWhoami(`status ${res.status}`)
      } catch {
        bootMark('server-loader: whoami got no answer — retrying in 400ms')
        await new Promise<void>((resolve) => setTimeout(resolve, 400))
        if (cancelled) return
        try {
          const endRetry = bootSpan('server-loader: whoami (retry)')
          res = await fetchWhoami()
          endRetry(`status ${res.status}`)
        } catch (e) {
          if (!cancelled) {
            const aborted = (e as Error)?.name === 'AbortError'
            reportFailure({
              reason: 'unreachable',
              address: selectedServer.address,
              // A rejected `fetch` is ambiguous: a browser reports a blocked
              // cross-origin request the same way it reports a dead socket, so
              // say both rather than sending the user to look for a stopped
              // server when the real answer is an origin the server rejects.
              detail: aborted
                ? 'Timed out — no answer within 5s. Is the server running?'
                : 'No response. Either the server is not running on this port, or it refused this page as a cross-origin request and the browser hid the reason.',
            })
            reveal()
          }
          return
        }
      }

      if (!res.ok) {
        if (!cancelled) {
          reportFailure(describeFailure(res.status, selectedServer.address))
          reveal()
        }
        return
      }

      // Connected: the previous failure (if any) is no longer true.
      if (failureToastId.current) {
        dismissToast(failureToastId.current)
        failureToastId.current = null
      }

      const whoami = await res.json().then(b => b?.data).catch(() => null)

      // Establish the API client credentials before any server-dependent
      // bootstrap runs. Calling /api/addon before this point sends the request
      // to the current origin with no identity.
      if (cancelled) return
      const currentServer = useConnectionStore.getState().getActiveServer()
      if (
        !currentServer ||
        currentServer.id !== selectedServer.id ||
        currentServer.address !== selectedServer.address ||
        currentServer.token !== selectedServer.token
      ) {
        return
      }
      const uuid = typeof whoami?.uuid === 'string' ? whoami.uuid : ''
      registerServerCredentials(selectedServer.id, apiBaseUrl(selectedServer.address), {
        token: selectedServer.token,
        uuid,
      })
      setDefaultServerId(selectedServer.id)
      setBaseUrl(apiBaseUrl(selectedServer.address))
      setCurrentUserUuid(uuid)
      useConnectionStore.getState().updateServer(selectedServer.id, {
        uuid,
        // Remember how the server sees us, so the UI can explain why a control
        // is or is not available (a local connection has no token to revoke).
        transport: typeof whoami?.transport === 'string' ? whoami.transport : undefined,
      })
      useConnectionStore.getState().setConnected(selectedServer.id, true)
      bootMark('server-loader: connected', `uuid ${uuid || 'none'}, transport ${typeof whoami?.transport === 'string' ? whoami.transport : 'unknown'}`)

      if (onServerReady) {
        // The pane bootstrap fetches the catalog and imports every extension
        // bundle. It runs in the background: `registerPanes` marks the registry
        // as loading before its first await, so a pane rendered before its
        // descriptor arrives shows a loading state, and the shell is not held
        // behind the overlay for a bundle that can be megabytes.
        void (async () => {
          const endPanes = bootSpan('server-loader: pane bootstrap (background)')
          try {
            const panesReady = await onServerReady(selectedServer)
            endPanes(panesReady ? 'panes ready' : 'catalog unavailable')
            if (!cancelled && !panesReady) {
              console.warn('[pane] server pane catalog unavailable; continuing with the app shell')
            }
          } catch (error) {
            endPanes('failed')
            console.warn('[pane] pane bootstrap failed:', error)
          }
        })()
      }

      if (cancelled) return
      try {
        const saved = await loadFocus()
        if (!cancelled && saved) {
          await loadFocusIntoStore(saved)
        }
      } catch {
        // Ignore focus load errors when no server is connected
      }

      if (!cancelled) {
        cleanup = setupAutoSave()
        reveal()
      }
    })()
    return () => {
      cancelled = true
      cleanup?.()
    }
  }, [activeServerId, activeServer?.address, activeServer?.token, onServerReady, reportFailure, dismissToast, reveal])

  // Clean up credentials when the focused server is removed or replaced.
  useEffect(() => {
    if (activeServerId == null) {
      setDefaultServerId(null)
      return
    }
    return () => {
      const previous = getDefaultServerId()
      if (previous != null && previous !== activeServerId) {
        unregisterServerCredentials(previous)
      }
    }
  }, [activeServerId])

  if (!ready) return null

  return <>{children}</>
}
