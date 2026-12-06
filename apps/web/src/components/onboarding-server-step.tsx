import { useCallback, useEffect, useState } from 'react'
import { Globe02Icon, ServerIcon } from '@hugeicons/core-free-icons'
import {
  useConnectionStore,
  activateServerConnection,
  addHostServerConnection,
} from '@/store/connection-store'
import {
  registerServerCredentials,
  setBaseUrl,
  setCurrentUserUuid,
  setDefaultServerId,
} from '@/lib/api-client'
import { detectLocal, refreshLocalDetection, type LocalDetection } from '@/lib/local-detect'
import { isTauri } from '@/lib/platform'
import { isHostOwned } from '@/lib/connections-bridge'
import { ServerDialog } from '@/components/dialog/server-dialog'
import { InstallServerHint } from '@/components/install-server'
import { Button, Icon } from '@zem-sh/ui'
import { cn } from '@/lib/utils'

/**
 * The onboarding "Server" step. Detection decides everything, identically on
 * desktop and in the browser:
 *
 *  - a running local server → one click to use it;
 *  - an installed-but-stopped one → say so (controls live in Settings/tray);
 *  - nothing local → a remote connection is the primary path, and the step
 *    must remain completable without any server at all.
 *
 * Detection is a same-origin request in a browser and an IPC call on desktop,
 * so it runs as soon as the step mounts — there is no permission to wait for.
 */

function addressOf(detection: LocalDetection): string {
  return `http://${detection.host ?? '127.0.0.1'}:${detection.port ?? 50051}`
}

export function ServerStep() {
  const servers = useConnectionStore(s => s.servers)
  const setActiveServer = useConnectionStore(s => s.setActiveServer)
  const addServer = useConnectionStore(s => s.addServer)

  const [detection, setDetection] = useState<LocalDetection | null>(null)
  const [probing, setProbing] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)

  const runDetection = useCallback(async (fresh = false) => {
    setProbing(true)
    try {
      setDetection(fresh ? await refreshLocalDetection() : await detectLocal())
    } finally {
      setProbing(false)
    }
  }, [])

  useEffect(() => {
    void runDetection()
  }, [runDetection])

  const useLocalServer = () => {
    if (!detection || detection.state !== 'running') return
    // Reached only when this browser is on the host's own machine, so the
    // server sees a loopback peer and a loopback origin: it treats the caller
    // as the owner and no credential is needed.
    const address = addressOf(detection)
    const existing = servers.find(s => s.address === address)
    if (existing) {
      void activateServerConnection(existing.id)
      return
    }
    if (isHostOwned()) {
      // The host keeps the list, so it is the host that adds the server.
      addHostServerConnection({ name: 'Local', address }).catch((error) => {
        console.warn('[onboarding] the host refused the local server:', error)
      })
      return
    }
    // Verified by detection moments ago, so skip the dialog's own probe.
    setBaseUrl(address)
    const id = addServer({
      name: 'Local',
      address,
      // Filled in by ServerLoader from `/api/auth/whoami` once connected.
      uuid: '',
      isLocal: true,
      transport: 'local',
    })
    registerServerCredentials(id, address, {})
    setDefaultServerId(id)
    setCurrentUserUuid('')
    setActiveServer(id)
  }

  const searchAgainButton = (
    <Button
      variant="outline"
      className="w-full"
      onClick={() => void runDetection(true)}
      disabled={probing}
    >
      <Icon icon={ServerIcon} size="md" className={cn(probing && 'animate-pulse')} />
      {probing ? 'Looking…' : 'Search again'}
    </Button>
  )

  const addRemoteButton = (
    <Button variant="outline" className="w-full" onClick={() => setDialogOpen(true)}>
      <Icon icon={Globe02Icon} size="md" />
      Add a remote server
    </Button>
  )

  if (!detection) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Zem connects to a server. Looking for one on this machine — you can also connect to a
          server somewhere else.
        </p>
        {addRemoteButton}
        <ServerDialog open={dialogOpen} onOpenChange={setDialogOpen} />
      </div>
    )
  }

  if (detection.state === 'running') {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-3">
            <div className="flex size-8 items-center justify-center rounded-full bg-green-500/15 text-green-800 dark:text-green-400">
              <Icon icon={ServerIcon} />
            </div>
            <div>
              <div className="text-sm font-medium">Local Zem server</div>
              <div className="text-[11px] text-muted-foreground">
                {addressOf(detection)}
                {detection.version ? ` · v${detection.version}` : ''}
              </div>
            </div>
          </div>
          <span className="text-[11px] text-green-800 dark:text-green-400">Running</span>
        </div>
        <Button className="w-full" onClick={useLocalServer}>
          Use this server
        </Button>
        {addRemoteButton}
        <ServerDialog open={dialogOpen} onOpenChange={setDialogOpen} />
      </div>
    )
  }

  if (detection.state === 'installed') {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-3">
            <div className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Icon icon={ServerIcon} />
            </div>
            <div>
              <div className="text-sm font-medium">Zem server is installed</div>
              <div className="text-[11px] text-muted-foreground">
                {detection.binaryPath ?? 'zem binary found'} · not running
              </div>
            </div>
          </div>
          <span className="text-[11px] text-muted-foreground">Stopped</span>
        </div>
        <p className="text-xs text-muted-foreground">
          {isTauri()
            ? 'Start it from the Zem tray icon or Settings → Zem server.'
            : 'Start it on the host machine — run zem server start in a terminal there.'}{' '}
          Until then you can connect to a server running elsewhere.
        </p>
        {addRemoteButton}
        <ServerDialog open={dialogOpen} onOpenChange={setDialogOpen} />
      </div>
    )
  }

  // Nothing local. In a browser, say why — the page may not be served by a
  // host at all, or this browser may be on a different machine than the host.
  const absentCopy = isTauri()
    ? 'There is no Zem server on this machine. Connect to a server running somewhere else — Zem works fine with a remote server only.'
    : detection.reason === 'remote'
      ? 'This browser is on another machine, and this host answers only its own machine: it will not manage a server for this browser, and it will not forward the server API either. Open this app on the machine that runs the host.'
      : 'This page is not being served by a Zem host, so it cannot look at this machine. Connect to a server running somewhere else.'

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4">
        <div className="flex items-center gap-3">
          <div className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Icon icon={Globe02Icon} />
          </div>
          <div>
            <div className="text-sm font-medium">No local Zem server</div>
            <div className="text-[11px] text-muted-foreground">Nothing to manage from here</div>
          </div>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{absentCopy}</p>
      <InstallServerHint />
      {addRemoteButton}
      {searchAgainButton}
      <ServerDialog open={dialogOpen} onOpenChange={setDialogOpen} />
    </div>
  )
}
