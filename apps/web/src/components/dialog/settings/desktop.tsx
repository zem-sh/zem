import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { DialogSection, DialogRow, DialogSeparator } from '../shared'
import { cn } from '@/lib/utils'
import { useDesktopStore } from '@/store/desktop-store'
import {
  setDesktopAutostart,
  setDesktopTrayVisible,
  setDesktopTrafficLightsVisible,
  serverStart,
  serverStop,
  serverRestart,
  openServerLog,
  openServerDir,
  type DesktopState,
} from '@/lib/desktop'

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

  const server = state?.server
  const ready = state !== null

  return (
    <div className="space-y-2">
      <DialogSection title="DESKTOP APP">
        <DialogRow label="Launch at Login" description="Start Zem automatically when you sign in">
          <Switch
            checked={state?.autostart ?? false}
            disabled={!ready || busy}
            onCheckedChange={enabled => run(() => setDesktopAutostart(enabled))}
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Show Traffic Lights" description="Show the macOS close, minimize and full-screen buttons">
          <Switch
            checked={state?.traffic_lights_visible ?? true}
            disabled={!ready || busy}
            onCheckedChange={visible => run(() => setDesktopTrafficLightsVisible(visible))}
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow
          label="Show Tray Icon"
          description="Hide the menu bar / system tray icon. Closing the window then quits instead of hiding."
        >
          <Switch
            checked={state?.tray_visible ?? true}
            disabled={!ready || busy}
            onCheckedChange={visible => run(() => setDesktopTrayVisible(visible))}
          />
        </DialogRow>
      </DialogSection>

      <DialogSection title="SERVER">
        <DialogRow
          label="Status"
          description={
            server
              ? server.running
                ? `Running · PID ${server.pid} · ${server.host}:${server.port}`
                : 'Stopped'
              : 'Loading…'
          }
        >
          <span
            className={cn(
              'size-2 rounded-full',
              server?.running ? 'bg-green-600 dark:bg-green-400' : 'bg-muted-foreground/40',
            )}
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Process" description="Start, stop or restart the Zem server this app manages">
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={!ready || busy || !!server?.running}
              onClick={() => run(serverStart)}
            >
              Start
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!ready || busy || !server?.running}
              onClick={() => run(serverStop)}
            >
              Stop
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!ready || busy}
              onClick={() => run(serverRestart)}
            >
              Restart
            </Button>
          </div>
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Files" description="Open the server's data directory or log file">
          <div className="flex items-center gap-1.5">
            <Button variant="outline" size="sm" disabled={busy} onClick={() => run(openServerDir)}>
              Data Directory
            </Button>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => run(openServerLog)}>
              Log File
            </Button>
          </div>
        </DialogRow>
        {error && <p className="px-2 pb-1 text-xs text-destructive">{error}</p>}
      </DialogSection>
    </div>
  )
}
