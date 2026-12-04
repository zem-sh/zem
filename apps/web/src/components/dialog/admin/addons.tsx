import { useState, useEffect } from 'react'
import { Icon } from '@zem-sh/pane'
import { HugeiconsIcon } from '@hugeicons/react'
import { ChevronRightIcon, GithubIcon, MoreHorizontalIcon, PlusIcon, RefreshCwIcon, ReloadIcon, RotateCcwIcon, Settings01Icon, TrashIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { addonApi, type AddonMeta, type AddonConfigField } from '@/lib/api'
import { apiFetch } from '@/lib/api-client'
import { DialogSection } from '../shared'
import { LoadingIndicator } from '@/components/loading-indicator'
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@zem-sh/pane'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useQuery, useMutation, useQueryClient, useIsFetching } from '@tanstack/react-query'
import { Accordion } from '@/components/accordion'
import { cn } from '@/lib/utils'
import { useToast } from '@/components/toast-provider'

interface AddonsPanelProps {
  addons: AddonMeta[]
}

export function AddonsPanel({ addons }: AddonsPanelProps) {
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const [expandedAddons, setExpandedAddons] = useState<Set<string>>(new Set())
  const [installOpen, setInstallOpen] = useState(false)
  const [installSource, setInstallSource] = useState('')
  const [installing, setInstalling] = useState(false)
  const [reloading, setReloading] = useState(false)
  const refreshing = useIsFetching({ queryKey: ['addons'] }) > 0

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ['addons'] })
    queryClient.invalidateQueries({ queryKey: ['addon-manifest'] })
  }

  // Rescan the server's addon directory without restarting the server: picks
  // up addons dropped in by hand, restarts ones whose files changed, and
  // unloads ones whose directory is gone.
  const handleReload = async () => {
    setReloading(true)
    try {
      const report = await addonApi.reload()
      queryClient.invalidateQueries({ queryKey: ['addons'] })
      queryClient.invalidateQueries({ queryKey: ['addon-manifest'] })
      queryClient.invalidateQueries({ queryKey: ['addon-settings'] })

      const parts = [
        report.reloaded.length > 0 ? `${report.reloaded.length} reloaded` : null,
        report.added.length > 0 ? `${report.added.length} added` : null,
        report.removed.length > 0 ? `${report.removed.length} removed` : null,
        report.unchanged.length > 0 ? `${report.unchanged.length} unchanged` : null,
      ].filter(Boolean)
      const summary = parts.length > 0 ? parts.join(' · ') : 'No addons found'

      if (report.failed.length > 0) {
        const first = report.failed[0]
        showToast({
          title: `Reload finished with ${report.failed.length} failure${report.failed.length === 1 ? '' : 's'}`,
          description: `${summary}. ${first.path}: ${first.error}`,
          status: 'error',
          duration: 6000,
        })
      } else {
        showToast({ title: 'Addons reloaded', description: summary, status: 'success' })
      }
    } catch (e: any) {
      showToast({
        title: 'Reload failed',
        description: e?.message || 'Could not reload addons',
        status: 'error',
      })
    } finally {
      setReloading(false)
    }
  }

  const toggleAddon = (id: string) => {
    setExpandedAddons(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleInstall = async () => {
    if (!installSource.trim()) return
    setInstalling(true)
    try {
      await addonApi.install(installSource.trim())
      showToast({ title: 'Addon installed', description: `Installed from ${installSource}`, status: 'success' })
      queryClient.invalidateQueries({ queryKey: ['addons'] })
      setInstallOpen(false)
      setInstallSource('')
    } catch (e: any) {
      showToast({
        title: 'Install failed',
        description: e?.message || 'Could not install addon',
        status: 'error',
      })
    } finally {
      setInstalling(false)
    }
  }

  return (
    <DialogSection
      title="ADDONS"
      className="bg-transparent border-none p-0"
      actions={
        <>
          <Button
            variant="ghost"
            onClick={handleReload}
            disabled={reloading}
            title="Reload addons from disk (picks up changes without restarting the server)"
            aria-label="Reload addons from disk"
          >
            <HugeiconsIcon icon={ReloadIcon} className={cn("size-3.5 mr-1", reloading && "animate-spin")} />
            {reloading ? 'Reloading...' : 'Reload'}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={handleRefresh}
            disabled={refreshing}
            title="Refresh addon list"
          >
            <HugeiconsIcon icon={RefreshCwIcon} className={cn("size-4", refreshing && "animate-spin")} />
          </Button>
          <Popover open={installOpen} onOpenChange={setInstallOpen}>
            <PopoverTrigger onClick={(e: React.MouseEvent) => e.stopPropagation()}>
              <Button variant='ghost'  >
                <HugeiconsIcon icon={PlusIcon} className="size-3.5 mr-1" /> Install
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 p-0 gap-0">
              <PopoverArrow />
              <PopoverHeader className="flex-row items-center justify-between border-b border-border p-2.5">
                <PopoverTitle>Install Addon</PopoverTitle>
              </PopoverHeader>
              <div className="p-3 space-y-3">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Source</Label>
                  <Input
                    value={installSource}
                    onChange={(e) => setInstallSource(e.target.value)}
                    placeholder="owner/repo or /path/to/manifest.toml"
                    className="h-7 text-xs"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleInstall()
                    }}
                  />
                  <p className="text-[10px] text-muted-foreground">
                    GitHub: owner/repo or owner/repo@version
                  </p>
                </div>
              </div>
              <PopoverFooter className="border-t border-border p-2.5">
                <Button
                  size="sm"
                  disabled={!installSource.trim() || installing}
                  onClick={handleInstall}
                  className="h-7 text-xs"
                >
                  {installing ? <LoadingIndicator size="sm" className="mr-1" /> : null}
                  {installing ? 'Installing...' : 'Install'}
                </Button>
              </PopoverFooter>
            </PopoverContent>
          </Popover>
        </>
      }
    >
      {addons.length === 0 ? (
        <div className="text-xs text-muted-foreground p-2">No addons installed.</div>
      ) : (
        <div className="space-y-2">
          {addons.map((addon) => (
            <AddonCard
              key={addon.id}
              addon={addon}
              expanded={expandedAddons.has(addon.id)}
              onToggle={() => toggleAddon(addon.id)}
            />
          ))}
        </div>
      )}
    </DialogSection>
  )
}

function AddonSettingsPopover({ addonId, config }: { addonId: string; config: AddonConfigField[] }) {
  const [resetKey, setResetKey] = useState(0)
  const [isDirty, setIsDirty] = useState(false)
  const [saveFn, setSaveFn] = useState<(() => void) | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [open, setOpen] = useState(false)

  const handleReset = () => {
    setResetKey(prev => prev + 1)
    setIsDirty(false)
  }

  const handleSave = () => {
    if (saveFn) {
      setIsSaving(true)
      saveFn()
      setTimeout(() => {
        setIsSaving(false)
        setOpen(false)
      }, 500)
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger onClick={(e: React.MouseEvent) => e.stopPropagation()}>
        <Button
          variant="ghost"
          className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground shrink-0"
          title="Addon settings"
        >
          <HugeiconsIcon icon={Settings01Icon} className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="center" className="w-80 p-0 gap-0" onClick={(e) => e.stopPropagation()}>
        <PopoverArrow />
        <PopoverHeader className="flex-row items-center justify-between border-b border-border p-2.5">
          <PopoverTitle>Settings</PopoverTitle>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={handleReset}
            className="h-6 w-6"
          >
            <HugeiconsIcon icon={RotateCcwIcon} className="size-3" />
          </Button>
        </PopoverHeader>
        <div className="p-3 max-h-[calc(55vh/var(--app-zoom))] overflow-y-auto">
          <AddonConfigForm
            key={resetKey}
            addonId={addonId}
            config={config}
            onDirtyChange={setIsDirty}
            onSaveReady={setSaveFn}
          />
        </div>
        <PopoverFooter className="border-t border-border p-2.5">
          <Button
            disabled={!isDirty || isSaving}
            onClick={handleSave}
          >
            {isSaving ? 'Saving...' : 'Save'}
          </Button>
        </PopoverFooter>
      </PopoverContent>
    </Popover>
  )
}

function AddonCard({ addon, expanded, onToggle }: { addon: AddonMeta; expanded: boolean; onToggle: () => void }) {
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const [uninstallOpen, setUninstallOpen] = useState(false)
  const [updating, setUpdating] = useState(false)
  const [uninstalling, setUninstalling] = useState(false)

  // Cached under ['addon-manifest', id] so install/update/uninstall
  // invalidations refresh the details in place instead of going stale.
  const { data: manifest, isPending: manifestLoading } = useQuery({
    queryKey: ['addon-manifest', addon.id],
    queryFn: async () => (await addonApi.getManifest(addon.id)) as any,
    enabled: expanded,
  })

  const operations = manifest?.operations ?? []
  const paneGroups = new Map<string, any[]>()
  for (const operation of operations) {
    const pane = operation.pane
    if (!paneGroups.has(pane)) paneGroups.set(pane, [])
    paneGroups.get(pane)!.push(operation)
  }

  // The core addon ships with the server and has no install source; only
  // registry-installed (third-party) addons can be updated or removed.
  const canManage = !addon.is_core && !!addon.source && addon.source !== 'builtin'

  const handleUpdate = async () => {
    setUpdating(true)
    try {
      await addonApi.update(addon.id)
      showToast({ title: 'Addon updated', description: `${addon.name} updated to latest version`, status: 'success' })
      queryClient.invalidateQueries({ queryKey: ['addons'] })
      queryClient.invalidateQueries({ queryKey: ['addon-manifest'] })
    } catch (e: any) {
      showToast({
        title: 'Update failed',
        description: e?.message || 'Could not update addon',
        status: 'error',
      })
    } finally {
      setUpdating(false)
    }
  }

  const handleUninstall = async () => {
    setUninstalling(true)
    try {
      await addonApi.uninstall(addon.id)
      showToast({ title: 'Addon uninstalled', description: `${addon.name} has been removed`, status: 'success' })
      queryClient.invalidateQueries({ queryKey: ['addons'] })
      queryClient.removeQueries({ queryKey: ['addon-manifest', addon.id] })
      queryClient.removeQueries({ queryKey: ['addon-settings', addon.id] })
      setUninstallOpen(false)
    } catch (e: any) {
      showToast({
        title: 'Uninstall failed',
        description: e?.message || 'Could not uninstall addon',
        status: 'error',
      })
    } finally {
      setUninstalling(false)
    }
  }

  return (
    <>
      <Accordion
        open={expanded}
        onOpenChange={onToggle}
        className="bg-card rounded-2xl border border-border"
        title={
          <div className="flex items-center gap-3 w-full px-3 py-1 text-left hover:bg-accent/50 transition-colors rounded-xl">
            <Icon
              icon={ChevronRightIcon}
              className={cn(
                "text-muted-foreground transition-transform duration-200 shrink-0",
                expanded && "rotate-90"
              )}
            />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-foreground">{addon.name}</span>
                <span className="text-[10px] text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded-md">{addon.version}</span>
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-[11px] text-muted-foreground font-mono">{addon.id}</span>
                {addon.author && (
                  <>
                    <span className="text-muted-foreground">·</span>
                    <span className="text-[11px] text-muted-foreground">by {addon.author}</span>
                  </>
                )}
                {(addon.repository ?? addon.source_url) && (
                  <>
                    <span className="text-muted-foreground">·</span>
                    <a
                      href={addon.repository ?? addon.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                    >
                      <Icon icon={GithubIcon} size="xs" />
                      {(addon.repository ?? addon.source_url)!.replace(/^https:\/\/(www\.)?/, '')}
                    </a>
                  </>
                )}
              </div>
            </div>
            {canManage && (
              <DropdownMenu>
                <DropdownMenuTrigger onClick={(e: React.MouseEvent) => e.stopPropagation()}>
                  <Button variant="ghost" size="icon-xs" className="shrink-0">
                    <HugeiconsIcon icon={MoreHorizontalIcon} className="size-3" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={handleUpdate} disabled={updating}>
                    <HugeiconsIcon icon={RefreshCwIcon} className={cn("size-3 mr-2", updating && "animate-spin")} />
                    Update
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setUninstallOpen(true)}
                    className="text-destructive"
                    disabled={uninstalling}
                  >
                    <HugeiconsIcon icon={TrashIcon} className="size-3 mr-2" />
                    Uninstall
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {manifest?.config && manifest.config.length > 0 && (
              <AddonSettingsPopover addonId={addon.id} config={manifest.config} />
            )}
          </div>
        }
      >
        <div className="border-t border-border/40 bg-secondary rounded-2xl m-1 p-3 space-y-3">
          {expanded && manifestLoading && (
            <div className="text-[11px] text-muted-foreground italic">Loading details...</div>
          )}
          {manifest && (
            <>
          {manifest.description && (
            <p className="text-[11px] text-muted-foreground leading-relaxed">{manifest.description}</p>
          )}

          {manifest.panes && manifest.panes.length > 0 && (
            <div>
              <h3 className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-2">Panes</h3>
              <div className="space-y-2">
                {manifest.panes.map(pane => (
                  <div key={pane.id} className="flex items-center gap-3">
                    <span className="text-[11px] font-medium text-foreground bg-muted/50 px-2 py-1 rounded-md min-w-[60px] text-center">{pane.name}</span>
                    {paneGroups.has(pane.id) ? (
                      <div className="flex flex-wrap gap-1.5">
                        {paneGroups.get(pane.id)!.map((operation: any) => (
                          <span key={`${operation.kind}:${operation.name}`} className="text-[11px] font-mono text-muted-foreground bg-muted/30 px-2 py-0.5 rounded">
                            {operation.kind}: {operation.name}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[11px] text-muted-foreground italic">No pane operations</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {manifest.events && manifest.events.length > 0 && (
            <div>
              <h3 className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-2">Events</h3>
              <div className="flex flex-wrap gap-1.5">
                {manifest.events.map((evt: any, i: number) => (
                  <span key={i} className="text-[11px] text-muted-foreground bg-muted/30 px-2 py-0.5 rounded">{evt.type}</span>
                ))}
              </div>
            </div>
          )}

          {manifest.collections && manifest.collections.length > 0 && (
            <div>
              <h3 className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-2">Collections</h3>
              <div className="flex flex-wrap gap-1.5">
                {manifest.collections.map((col: any) => (
                  <span key={col.id} className="text-[11px] text-muted-foreground bg-muted/30 px-2 py-0.5 rounded">{col.name}</span>
                ))}
              </div>
            </div>
          )}
          </>
          )}
        </div>
      </Accordion>

      <Dialog open={uninstallOpen} onOpenChange={setUninstallOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Uninstall {addon.name}?</DialogTitle>
            <DialogDescription>
              This will remove the addon and all its data. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUninstallOpen(false)} disabled={uninstalling}>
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

function AddonConfigForm({ addonId, config, onDirtyChange, onSaveReady }: { addonId: string; config: AddonConfigField[]; onDirtyChange: (dirty: boolean) => void; onSaveReady: (fn: () => void) => void }) {
  const queryClient = useQueryClient()
  const [settings, setSettings] = useState<Record<string, any>>({})
  const [isDirty, setIsDirty] = useState(false)

  const { data: savedSettings } = useQuery({
    queryKey: ['addon-settings', addonId],
    queryFn: () => addonApi.getSettings(addonId),
    staleTime: 60_000,
  })

  const { data: currentUser } = useQuery({
    queryKey: ['current-user'],
    queryFn: async () => {
      const res = await apiFetch<{ data: { role: string } }>('/api/user/info')
      return res.data
    },
    staleTime: 300_000,
  })

  const isAdmin = currentUser?.role === 'admin'

  const mutation = useMutation({
    mutationFn: (newSettings: Record<string, any>) => addonApi.updateSettings(addonId, newSettings),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['addon-settings', addonId] })
      setIsDirty(false)
      onDirtyChange(false)
    },
  })

  useEffect(() => {
    if (savedSettings) {
      const merged: Record<string, any> = {}
      for (const field of config) {
        merged[field.name] = savedSettings[field.name] ?? field.default
      }
      setSettings(merged)
    }
  }, [savedSettings, config])

  useEffect(() => {
    onSaveReady(() => mutation.mutate(settings))
  }, [settings, mutation])

  const handleChange = (name: string, value: any) => {
    setSettings(prev => ({ ...prev, [name]: value }))
    setIsDirty(true)
    onDirtyChange(true)
  }

  if (config.length === 0) return null

  return (
    <div className="space-y-3">
      {config.map(field => (
        <ConfigFieldInput
          key={field.name}
          field={field}
          value={settings[field.name]}
          onChange={(v) => handleChange(field.name, v)}
          disabled={!isAdmin}
        />
      ))}
      {!isAdmin && (
        <p className="text-[10px] text-muted-foreground italic">Only admin users can change addon settings.</p>
      )}
    </div>
  )
}

function ConfigFieldInput({ field, value, onChange, disabled }: { field: AddonConfigField; value: any; onChange: (v: any) => void; disabled?: boolean }) {
  const displayValue = value ?? field.default
  const unitMatch = field.label.match(/\(([^)]+)\)/)
  const unit = unitMatch ? unitMatch[1] : null
  const labelWithoutUnit = unitMatch ? field.label.replace(/\s*\([^)]+\)/, '') : field.label

  if (field.choices && field.choices.length > 0) {
    return (
      <div className="space-y-1">
        <Label className="text-[11px] text-muted-foreground">{field.label}</Label>
        {field.description && (
          <p className="text-[10px] text-muted-foreground">{field.description}</p>
        )}
        <Select value={String(displayValue)} onValueChange={onChange} disabled={disabled}>
          <SelectTrigger className="h-7 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {field.choices.map(choice => (
              <SelectItem key={choice.value} value={choice.value} className="text-xs">
                {choice.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    )
  }

  if (field.type === 'number') {
    return (
      <div className="space-y-1">
        <Label className="text-[11px] text-muted-foreground">{labelWithoutUnit}</Label>
        {field.description && (
          <p className="text-[10px] text-muted-foreground">{field.description}</p>
        )}
        <div className="relative">
          <Input
            type="number"
            value={displayValue}
            onChange={(e) => onChange(e.target.value)}
            className="h-7 text-xs pr-8"
            disabled={disabled}
          />
          {unit && (
            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">
              {unit}
            </span>
          )}
        </div>
      </div>
    )
  }

  if (field.type === 'boolean') {
    return (
      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={displayValue === 'true' || displayValue === true}
          onChange={(e) => onChange(e.target.checked ? 'true' : 'false')}
          className="rounded"
          disabled={disabled}
        />
        <Label className="text-[11px] text-muted-foreground">{field.label}</Label>
        {field.description && (
          <p className="text-[10px] text-muted-foreground">{field.description}</p>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-1">
      <Label className="text-[11px] text-muted-foreground">{field.label}</Label>
      {field.description && (
        <p className="text-[10px] text-muted-foreground">{field.description}</p>
      )}
      <Input
        type="text"
        value={displayValue}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 text-xs"
        disabled={disabled}
      />
    </div>
  )
}
