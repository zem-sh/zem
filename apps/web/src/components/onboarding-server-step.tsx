import { useCallback, useEffect, useState } from 'react'
import { Globe02Icon, ServerIcon } from '@hugeicons/core-free-icons'
import { detectLocal, refreshLocalDetection, type LocalDetection } from '@/lib/local-detect'
import { isTauri } from '@/lib/platform'
import { ServerDialog } from '@/components/dialog/server-dialog'
import { InstallServerHint } from '@/components/install-server'
import { Button, Icon } from '@zem-sh/ui'
import { cn } from '@/lib/utils'

/**
 * The onboarding "Server" step. Detection decides everything, identically on
 * desktop and in the browser:
 *
 *  - a running local server → say so; the host already connects to it;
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
    <div className="flex justify-end">
      <Button variant="ghost" onClick={() => setDialogOpen(true)}>
        <Icon icon={Globe02Icon} size="md" />
        Add a remote server
      </Button>
    </div>
  )

  if (!detection) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Looking for a server on this machine.
        </p>
        {addRemoteButton}
        <ServerDialog open={dialogOpen} onOpenChange={setDialogOpen} />
      </div>
    )
  }

  if (detection.state === 'running') {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-lg bg-accent/30 p-4 transition-colors hover:bg-accent/50">
          <div className="flex items-center gap-3">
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
        {addRemoteButton}
        <ServerDialog open={dialogOpen} onOpenChange={setDialogOpen} />
      </div>
    )
  }

  if (detection.state === 'installed') {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-lg bg-accent/30 p-4 transition-colors hover:bg-accent/50">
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
            : 'Run zem server start in a terminal on the host machine.'}
        </p>
        {addRemoteButton}
        <ServerDialog open={dialogOpen} onOpenChange={setDialogOpen} />
      </div>
    )
  }

  // Nothing local. In a browser, say why — the page may not be served by a
  // host at all, or this browser may be on a different machine than the host.
  const absentCopy = isTauri()
    ? 'No Zem server on this machine. Connect to one running elsewhere.'
    : detection.reason === 'remote'
      ? 'This browser is on another machine, so the host cannot manage a server for it. Open the app on the machine that runs the host.'
      : 'This page is not served by a Zem host, so it cannot see this machine. Connect to a server running elsewhere.'

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-lg bg-accent/30 p-4 transition-colors hover:bg-accent/50">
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
