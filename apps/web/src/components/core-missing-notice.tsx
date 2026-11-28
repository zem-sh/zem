import { useState } from 'react'
import { Icon } from '@zem-sh/pane'
import { HugeiconsIcon } from '@hugeicons/react'
import { Download01Icon, RefreshCwIcon, TriangleAlertIcon } from '@hugeicons/core-free-icons'
import { usePaneStatusStore } from '@/store/pane-status-store'
import { canInstallCoreExtension } from '@/lib/platform'
import { retryCorePaneSystem, installCoreExtensionAndReload } from '@/lib/pane-setup'
import { Button } from './ui/button'
import { cn } from '@/lib/utils'

/**
 * Floating notice shown when the active server expects panes the layout
 * cannot render. Without this, a missing core addon (server side) or a missing
 * core extension (host side) just yields an empty layout. Clicks outside the
 * card pass through, so the user can still reach the sidebar and settings.
 */
export function CoreMissingNotice() {
  const status = usePaneStatusStore(s => s.status)
  const installing = usePaneStatusStore(s => s.installing)
  const error = usePaneStatusStore(s => s.error)
  const [retrying, setRetrying] = useState(false)

  const addonMissing = status === 'core-addon-missing'
  const extensionMissing = status === 'core-extension-missing'
  if (!addonMissing && !extensionMissing) return null

  const busy = installing || retrying
  const installable = canInstallCoreExtension()

  const handleRetry = async () => {
    setRetrying(true)
    try {
      await retryCorePaneSystem()
    } finally {
      setRetrying(false)
    }
  }

  const handleInstall = async () => {
    if (installing) return
    await installCoreExtensionAndReload()
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-background/50">
      <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-lg">
        <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <Icon icon={TriangleAlertIcon} size="2xl" />
        </div>

        <div className="text-sm font-medium">
          {addonMissing ? 'Zem\u2019s core addon is missing' : 'Zem\u2019s panes are unavailable'}
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          {addonMissing
            ? 'The server has no core addon (sh.zem.base), so it declares no panes. It installs the addon on startup \u2014 check that the server can reach the network, then retry.'
            : 'The core pane extension (sh.zem.base) is not installed on this machine, so no panes can load.'}
        </div>

        {error && (
          <div className="mt-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-[11px] text-destructive">
            {error}
          </div>
        )}

        <div className="mt-5 flex items-center justify-center gap-2">
          {extensionMissing && installable && (
            <Button variant="default" onClick={handleInstall} disabled={busy}>
              <HugeiconsIcon icon={Download01Icon} className={cn('size-3.5', installing && 'animate-pulse')} />
              {installing ? 'Installing\u2026' : 'Install extension'}
            </Button>
          )}
          <Button variant={extensionMissing && installable ? 'outline' : 'default'} onClick={handleRetry} disabled={busy}>
            <HugeiconsIcon icon={RefreshCwIcon} className={cn('size-3.5', retrying && 'animate-spin')} />
            Retry
          </Button>
        </div>

        {extensionMissing && !installable && (
          <div className="mt-3 text-[11px] text-muted-foreground">
            This host cannot install extensions. Place the core bundle in{' '}
            <span className="font-mono">~/.zem/extensions/sh.zem.base</span>.
          </div>
        )}
      </div>
    </div>
  )
}
