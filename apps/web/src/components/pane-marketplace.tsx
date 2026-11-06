import { useMemo, useState } from 'react'
import { Plus, Trash2, Package, Terminal, FolderTree, BarChart3, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { useRegisteredPanes } from '@zem-sh/pane'
import { installPane, uninstallPane, getInstalledPanes, getPersistedPanes, type PersistedPane } from '@/lib/pane-loader'
import { useToast } from '@/components/toast-provider'
import { corePaneId } from '@/lib/core-extension'
import { paneName } from '@/lib/pane-title'
import { LoadingIndicator } from '@/components/loading-indicator'
import { DialogSection } from '@/components/dialog/shared'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  PopoverHeader,
  PopoverTitle,
  PopoverArrow,
  PopoverFooter,
} from '@/components/ui/popover'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

const BUILT_IN_PANES = [
  { id: corePaneId('terminal'), title: 'Terminal', icon: Terminal },
  { id: corePaneId('explorer'), title: 'Explorer', icon: FolderTree },
  { id: corePaneId('stats'), title: 'Stats', icon: BarChart3 },
  { id: corePaneId('general'), title: 'Empty', icon: Square },
] as const

const BUILT_IN_IDS: Set<string> = new Set(BUILT_IN_PANES.map(p => p.id))

export function PaneMarketplace() {
  const { showToast } = useToast()
  const [persistedPanes, setPersistedPanes] = useState<PersistedPane[]>(getPersistedPanes)
  const [installOpen, setInstallOpen] = useState(false)
  const [packageName, setPackageName] = useState('')
  const [version, setVersion] = useState('latest')
  const [installing, setInstalling] = useState(false)
  const [uninstallTarget, setUninstallTarget] = useState<string | null>(null)
  const [uninstalling, setUninstalling] = useState(false)

  const loadedPaneNames = new Set(getInstalledPanes().map(p => p.packageName))
  const registeredPanes = useRegisteredPanes()
  const extraPanes = useMemo(
    () => registeredPanes.filter(p => !BUILT_IN_IDS.has(p.id)),
    [registeredPanes],
  )

  const handleInstall = async () => {
    if (!packageName.trim()) return
    setInstalling(true)
    try {
      await installPane(packageName.trim(), version)
      setPersistedPanes(getPersistedPanes())
      showToast({
        title: 'Pane installed',
        description: `${packageName} has been installed`,
        status: 'success',
      })
      setInstallOpen(false)
      setPackageName('')
      setVersion('latest')
    } catch (e: any) {
      showToast({
        title: 'Install failed',
        description: e?.message || 'Could not install pane',
        status: 'error',
      })
    } finally {
      setInstalling(false)
    }
  }

  const handleUninstall = async () => {
    if (!uninstallTarget) return
    setUninstalling(true)
    try {
      await uninstallPane(uninstallTarget)
      setPersistedPanes(getPersistedPanes())
      showToast({
        title: 'Pane uninstalled',
        description: `${uninstallTarget} has been removed`,
        status: 'success',
      })
      setUninstallTarget(null)
    } catch (e: any) {
      showToast({
        title: 'Uninstall failed',
        description: e?.message || 'Could not uninstall pane',
        status: 'error',
      })
    } finally {
      setUninstalling(false)
    }
  }

  return (
    <>
      <div className="space-y-4">
        <DialogSection
          title="PANES"
          className="p-1"
          actions={
            <Popover open={installOpen} onOpenChange={setInstallOpen}>
              <PopoverTrigger onClick={(e: React.MouseEvent) => e.stopPropagation()}>
                <Button variant="ghost">
                  <Plus className="size-3.5 " /> Install
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 p-0 gap-0">
                <PopoverArrow />
                <PopoverHeader className="flex-row items-center justify-between border-b border-border p-2.5">
                  <PopoverTitle>Install Pane</PopoverTitle>
                </PopoverHeader>
                <div className="p-3 space-y-3">
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Package name</Label>
                    <Input
                      value={packageName}
                      onChange={(e) => setPackageName(e.target.value)}
                      placeholder="@scope/package-name"
                      className="h-7 text-xs"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleInstall()
                      }}
                    />
                    <p className="text-[10px] text-muted-foreground/70">
                      npm package published with an ES module bundle
                    </p>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Version</Label>
                    <Input
                      value={version}
                      onChange={(e) => setVersion(e.target.value)}
                      placeholder="latest"
                      className="h-7 text-xs"
                    />
                  </div>
                </div>
                <PopoverFooter className="border-t border-border p-2.5">
                  <Button
                    size="sm"
                    disabled={!packageName.trim() || installing}
                    onClick={handleInstall}
                    className="h-7 text-xs"
                  >
                    {installing ? <LoadingIndicator size="sm" className="mr-1" /> : null}
                    {installing ? 'Installing...' : 'Install'}
                  </Button>
                </PopoverFooter>
              </PopoverContent>
            </Popover>
          }
        >
          {/* Default built-in panes */}
          {BUILT_IN_PANES.map((pane) => {
            const Icon = pane.icon
            const isRegistered = registeredPanes.some(p => p.id === pane.id)
            return (
              <div
                key={pane.id}
                className="flex items-center gap-3 rounded-lg border border-border p-2.5"
              >
                <Icon className="size-4 shrink-0 text-foreground" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-foreground truncate">
                      {pane.title}
                    </span>
                    <span className="text-[10px] text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded-md">
                      {paneName(pane.id)}
                    </span>
                    <span className="text-[10px] text-muted-foreground/50">built-in</span>
                  </div>
                  {!isRegistered && (
                    <span className="text-[10px] text-amber-400">
                      Not loaded — register() may not have been called
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </DialogSection>

        {/* Extra registered panes (user-installed, not built-in) */}
        {extraPanes.length > 0 && (
          <DialogSection title="INSTALLED" className="p-1">
            {extraPanes.map((desc) => {
              const Icon = desc.icon
          const userInstalled = persistedPanes.find(
            p => loadedPaneNames.has(p.packageName) || p.packageName === paneName(desc.id),
          )
              return (
                <div
                  key={desc.id}
                  className="flex items-center gap-3 rounded-lg border border-border p-2.5"
                >
                  {Icon ? (
                    <Icon className="size-4 shrink-0 text-foreground" />
                  ) : (
                    <Package className="size-4 text-muted-foreground shrink-0" />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-foreground truncate">
                        {desc.title}
                      </span>
                      <span className="text-[10px] text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded-md">
                        {paneName(desc.id)}
                      </span>
                      <span className="text-[10px] text-muted-foreground/50">
                        {userInstalled ? `v${userInstalled.version}` : 'loaded'}
                      </span>
                    </div>
                  </div>
                </div>
              )
            })}
          </DialogSection>
        )}

        {/* User-installed packages list */}
        {persistedPanes.length > 0 && (
          <DialogSection title="PACKAGES" className="p-1">
            {persistedPanes.map((pane) => {
              const isLoaded = loadedPaneNames.has(pane.packageName)
              return (
                <div
                  key={pane.packageName}
                  className="flex items-center gap-3 rounded-lg border border-border p-2.5"
                >
                  <Package className="size-4 text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-foreground truncate">
                        {pane.packageName}
                      </span>
                      <span className="text-[10px] text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded-md">
                        {pane.version}
                      </span>
                    </div>
                    <span className={`text-[10px] ${isLoaded ? 'text-emerald-400' : 'text-muted-foreground'}`}>
                      {isLoaded ? 'Loaded' : 'Not loaded'}
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="h-7 w-7 text-muted-foreground hover:text-destructive shrink-0"
                    onClick={() => setUninstallTarget(pane.packageName)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              )
            })}
          </DialogSection>
        )}
      </div>

      <Dialog open={!!uninstallTarget} onOpenChange={(o) => { if (!o) setUninstallTarget(null) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Uninstall pane?</DialogTitle>
            <DialogDescription>
              This will remove {uninstallTarget} and any existing panes of this kind will show as "Unknown pane".
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUninstallTarget(null)} disabled={uninstalling}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleUninstall}
              disabled={uninstalling}
            >
              {uninstalling ? <LoadingIndicator size="sm" className="mr-1" /> : null}
              {uninstalling ? 'Uninstalling...' : 'Uninstall'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
