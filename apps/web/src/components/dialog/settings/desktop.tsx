import { useCallback, useEffect, useState } from 'react'
import { DialogSection, DialogRow, DialogSeparator } from '../shared'
import { cn } from '@/lib/utils'
import { useDesktopStore } from '@/store/desktop-store'
import {
  setDesktopAutostart,
  setDesktopTrayVisible,
  setDesktopTrafficLightsVisible,
  hostServerStart,
  hostServerStop,
  hostServerRestart,
  openServerLog,
  openServerDir,
  type DesktopState,
} from '@/lib/desktop'
import { detectLocal, refreshLocalDetection, type LocalDetection } from '@/lib/local-detect'
import { ServerDialog } from '@/components/dialog/server-dialog'
import { RELEASES_URL } from '@/components/install-server'
import { Button, Switch } from '@zem-sh/ui'

/** The server runs as a separate process, so poll its state while the panel is open. */
const STATUS_POLL_INTERVAL_MS = 2000

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function DesktopSettings() {
  const state = useDesktopStore(s => s.state)
  const setState = useDesktopStore(s => s.setState)
  const refreshDesktopState = useDesktopStore(s => s.refresh)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      await refreshDesktopState()
      setError(null)
    } catch (e) {
      setError(message(e))
    }
  }, [refreshDesktopState])

  useEffect(() => {
    void refresh()
    const timer = setInterval(refresh, STATUS_POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [refresh])

  const run = useCallback(async (action: () => Promise<unknown>) => {
    setBusy(true)
    try {
      const result = await action()
      if (result && typeof result === 'object' && 'traffic_lights_visible' in result) {
        setState(result as DesktopState)
      }
      setError(null)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
      void refresh()
    }
  }, [refresh, setState])

  const ready = state !== null

  return (
    <>
      <DialogSection title="DESKTOP APP" firstSection>
        <DialogRow label="Launch at Login" itemId="settings-desktop-launch-at-login" description="Start Zem automatically when you sign in">
          <Switch
            checked={state?.autostart ?? false}
            disabled={!ready || busy}
            onCheckedChange={enabled => run(() => setDesktopAutostart(enabled))}
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Show Traffic Lights" itemId="settings-desktop-traffic-lights" description="Show the macOS close, minimize and full-screen buttons">
          <Switch
            checked={state?.traffic_lights_visible ?? true}
            disabled={!ready || busy}
            onCheckedChange={visible => run(() => setDesktopTrafficLightsVisible(visible))}
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow
          label="Show Tray Icon"
          itemId="settings-desktop-tray-icon"
          description="Hide the menu bar / system tray icon. Closing the window then quits instead of hiding."
        >
          <Switch
            checked={state?.tray_visible ?? true}
            disabled={!ready || busy}
            onCheckedChange={visible => run(() => setDesktopTrayVisible(visible))}
          />
        </DialogRow>
        {error && <p className="px-2 pb-1 text-xs text-destructive">{error}</p>}
      </DialogSection>

      <ServerSection />
    </>
  )
}

/**
 * The local Zem server, as the host's detection sees it. Detection is expensive
 * (up to two HTTP probe timeouts), so the first read reuses the boot-time probe
 * and a forced re-probe runs only on demand — never on the status poll.
 */
function ServerSection() {
  const [detection, setDetection] = useState<LocalDetection | null>(null)
  const [detecting, setDetecting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)

  const rescan = useCallback(async () => {
    setDetecting(true)
    try {
      setDetection(await refreshLocalDetection())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setDetecting(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void detectLocal()
      .then((result) => {
        if (!cancelled) setDetection(result)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancelled = true
    }
  }, [])

  const run = useCallback(async (action: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await action()
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
      // The action changed what is running — detection must not go stale.
      void rescan()
    }
  }, [rescan])

  if (detection === null || detection.state === 'absent') {
    return (
      <DialogSection title="SERVER">
        <DialogRow
          label={detection === null ? 'Checking for a local server…' : 'No local Zem server'}
          itemId="settings-desktop-server-status"
          description={
            detection === null
              ? undefined
              : 'Nothing is running and no zem binary was found on this machine. Zem works with a remote server only.'
          }
        >
          <Button
            variant="outline"
            size="sm"
            disabled={detecting}
            onClick={() => setDialogOpen(true)}
          >
            Add Server
          </Button>
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Search again" itemId="settings-desktop-server-search-again" description="Re-check this machine for a local Zem server">
          <Button variant="outline" size="sm" disabled={detecting} onClick={() => void rescan()}>
            {detecting ? 'Searching…' : 'Rescan'}
          </Button>
        </DialogRow>
        <DialogSeparator />
        <DialogRow
          label="Install a Zem server"
          itemId="settings-desktop-server-install"
          description="Zem does not install one for you — download a build, put it on your PATH, then run zem server start"
        >
          <a
            className="text-xs underline underline-offset-2"
            href={RELEASES_URL}
            target="_blank"
            rel="noreferrer"
          >
            Releases
          </a>
        </DialogRow>
        {error && <p className="px-2 pb-1 text-xs text-destructive">{error}</p>}
        <ServerDialog open={dialogOpen} onOpenChange={setDialogOpen} />
      </DialogSection>
    )
  }

  const running = detection.state === 'running'
  const statusDescription =
    running
      ? `Running · ${detection.host ?? '127.0.0.1'}:${detection.port ?? 50051}${detection.version ? ` · v${detection.version}` : ''}`
      : `Not running · ${detection.binaryPath ?? 'zem binary found'}`

  return (
    <DialogSection title="SERVER">
      <DialogRow label="Status" itemId="settings-desktop-server-status" description={statusDescription}>
        <span
          className={cn(
            'size-2 rounded-full',
            running ? 'bg-green-600 dark:bg-green-400' : 'bg-muted-foreground/40',
          )}
        />
      </DialogRow>
      <DialogSeparator />
      <DialogRow
        label="Process"
        itemId="settings-desktop-server-process"
        description={running ? 'Stop or restart the server on this machine' : 'Start the installed Zem server'}
      >
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            disabled={busy || detecting || running}
            onClick={() => run(hostServerStart)}
          >
            Start
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={busy || detecting || !running}
            onClick={() => run(hostServerStop)}
          >
            Stop
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={busy || detecting || !running}
            onClick={() => run(hostServerRestart)}
          >
            Restart
          </Button>
        </div>
      </DialogRow>
      <DialogSeparator />
      <DialogRow label="Files" itemId="settings-desktop-server-files" description="Open the server's data directory or log file">
        <div className="flex items-center gap-1.5">
          <Button variant="outline" size="sm" disabled={busy} onClick={() => run(openServerDir)}>
            Data Directory
          </Button>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => run(openServerLog)}>
            Log File
          </Button>
        </div>
      </DialogRow>
      <DialogSeparator />
      <DialogRow label="Search again" itemId="settings-desktop-server-search-again" description="Re-check this machine for a local Zem server">
        <Button variant="outline" size="sm" disabled={detecting} onClick={() => void rescan()}>
          {detecting ? 'Searching…' : 'Rescan'}
        </Button>
      </DialogRow>
      {error && <p className="px-2 pb-1 text-xs text-destructive">{error}</p>}
    </DialogSection>
  )
}
