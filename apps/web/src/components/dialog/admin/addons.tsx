import { useState, useEffect, useRef, useMemo } from 'react'
import { GithubIcon, PackageIcon, PlusIcon, RefreshCwIcon, ReloadIcon, Settings01Icon, TrashIcon, UserIcon } from '@hugeicons/core-free-icons'
import { useRegisteredPanes } from '@zem-sh/pane'
import { addonApi, type AddonMeta, type AddonConfigField, type AddonManifest, type AddonPaneRef } from '@/lib/api'
import { ExtensionCard, type ExtensionCardPane } from '@/components/extension-card'
import { AddonPaneSettingsDialog } from './addon-variants'
import { AddonConfigSections } from './addon-config-sections'
import { apiFetch } from '@/lib/api-client'
import { DialogSection } from '../shared'
import { LoadingIndicator } from '@/components/loading-indicator'
import { useQuery, useMutation, useQueryClient, useIsFetching } from '@tanstack/react-query'
import { cn } from '@/lib/utils'
import { useToast } from '@/components/toast-provider'
import {
  Icon,
  Button,
  Input,
  Field,
  FieldLabel,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@zem-sh/ui'

interface AddonsPanelProps {
  addons: AddonMeta[]
}

export function AddonsPanel({ addons }: AddonsPanelProps) {
  const { showToast } = useToast()
  const queryClient = useQueryClient()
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
      itemId="admin-addons"
      firstSection
      actions={
        <>
          <Button
            variant="ghost"
            onClick={handleReload}
            disabled={reloading}
            title="Reload addons from disk (picks up changes without restarting the server)"
            aria-label="Reload addons from disk"
          >
            <Icon icon={ReloadIcon} className={cn("size-3.5 mr-1", reloading && "animate-spin")} />
            {reloading ? 'Reloading...' : 'Reload'}
          </Button>
          <Button
            variant="ghost"
            onClick={handleRefresh}
            disabled={refreshing}
            title="Refresh addon list"
          >
            <Icon icon={RefreshCwIcon} className={cn("size-3.5 mr-1", refreshing && "animate-spin")} />
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </Button>
          <Button variant="ghost" onClick={() => setInstallOpen(true)}>
            <Icon icon={PlusIcon} size="md" className="mr-1" /> Install
          </Button>
        </>
      }
    >
      {addons.length === 0 ? (
        <div className="text-xs text-muted-foreground p-2">No addons installed.</div>
      ) : (
        <div className="space-y-2">
          {addons.map((addon) => (
            <AddonCard key={addon.id} addon={addon} />
          ))}
        </div>
      )}

      <Dialog open={installOpen} onOpenChange={setInstallOpen}>
        <DialogContent showCloseButton={false} className="sm:max-w-sm">
          <DialogTitle>Install Add-on</DialogTitle>
          <Field>
            <FieldLabel>Source</FieldLabel>
            <Input
              value={installSource}
              onChange={(e) => setInstallSource(e.target.value)}
              placeholder="owner/repo or /path/to/manifest.toml"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleInstall()
              }}
            />
          </Field>
          <p className="px-2 text-[11px] text-muted-foreground">
            GitHub: owner/repo or owner/repo@version
          </p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setInstallOpen(false)} disabled={installing}>
              Cancel
            </Button>
            <Button
              className="w-32"
              disabled={!installSource.trim() || installing}
              onClick={handleInstall}
            >
              {installing ? <LoadingIndicator size="sm" className="mr-1" /> : null}
              {installing ? 'Installing...' : 'Install'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DialogSection>
  )
}

function AddonSettingsDialog({ addonId, addonName, config }: { addonId: string; addonName: string; config: AddonConfigField[] }) {
  const [open, setOpen] = useState(false)
  const [resetKey, setResetKey] = useState(0)
  const [isDirty, setIsDirty] = useState(false)
  const [saveFn, setSaveFn] = useState<(() => Promise<unknown>) | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) {
      setIsDirty(false)
      setIsSaving(false)
    }
  }

  const handleSave = () => {
    if (!saveFn) return
    setIsSaving(true)
    saveFn()
      .then(() => {
        setOpen(false)
        setIsDirty(false)
      })
      .catch(() => {})
      .finally(() => setIsSaving(false))
  }

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="text-muted-foreground hover:text-foreground shrink-0"
        title="Addon settings"
        onClick={(e) => {
          e.stopPropagation()
          setOpen(true)
        }}
      >
        <Icon icon={Settings01Icon} size="md" />
      </Button>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent showCloseButton={false} className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Icon icon={Settings01Icon} size="md" className="shrink-0 text-muted-foreground" />
              {addonName} settings
            </DialogTitle>
            <DialogDescription className="px-2">Settings shared across all {addonName} panes.</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto">
            <AddonConfigForm
              key={resetKey}
              addonId={addonId}
              config={config}
              onDirtyChange={setIsDirty}
              onSaveReady={setSaveFn}
            />
          </div>
          <DialogFooter>
            {isDirty && <span className="mr-auto self-center text-[11px] text-muted-foreground">Unsaved changes</span>}
            <Button
              variant="ghost"
              onClick={() => {
                setResetKey(k => k + 1)
                setIsDirty(false)
              }}
              disabled={!isDirty || isSaving}
            >
              Reset
            </Button>
            <Button variant="ghost" onClick={() => handleOpenChange(false)} disabled={isSaving}>
              Cancel
            </Button>
            <Button onClick={handleSave} className="w-32" disabled={!isDirty || isSaving}>
              {isSaving ? 'Saving...' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function AddonCard({ addon }: { addon: AddonMeta }) {
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const registeredPanes = useRegisteredPanes()
  const [uninstallOpen, setUninstallOpen] = useState(false)
  const [updating, setUpdating] = useState(false)
  const [uninstalling, setUninstalling] = useState(false)
  const [settingsPane, setSettingsPane] = useState<{ pane: AddonPaneRef; fields: AddonConfigField[] } | null>(null)

  // Cached under ['addon-manifest', id] so install/update/uninstall
  // invalidations refresh the details in place instead of going stale.
  const { data: manifest } = useQuery({
    queryKey: ['addon-manifest', addon.id],
    queryFn: async () => (await addonApi.getManifest(addon.id)) as AddonManifest,
  })

  const manifestPanes: AddonPaneRef[] = manifest?.panes ?? []
  const manifestOperations = manifest?.operations ?? []
  const configFields: AddonConfigField[] = manifest?.config ?? []
  // Stable identity while the manifest is unchanged: a fresh array on every
  // card render would re-run the settings form's reset effect and discard
  // in-progress edits.
  const globalConfig = useMemo(
    () => configFields.filter(field => !field.pane),
    [configFields],
  )
  const descriptorById = new Map(registeredPanes.map(pane => [pane.id ?? pane.kind, pane]))
  const panes: ExtensionCardPane[] = manifestPanes.map(pane => {
    const descriptor = descriptorById.get(pane.id)
    const paneFields = configFields.filter(field => field.pane === pane.id)
    const hasSettings = (pane.variants?.length ?? 0) > 0 || paneFields.length > 0
    return {
      key: pane.id,
      icon: descriptor?.icon ?? PackageIcon,
      title: descriptor?.title ?? pane.name,
      description: descriptor?.description ?? pane.name,
      settingsIcon: hasSettings,
      onSettings: hasSettings ? () => setSettingsPane({ pane, fields: paneFields }) : undefined,
    }
  })
  const firstDescriptor = descriptorById.get(manifestPanes[0]?.id ?? '')
  const paneCount = manifestPanes.length || (addon.panes?.length ?? 0)
  const repository = addon.repository ?? addon.source_url
  const settingsPaneDescriptor = settingsPane ? descriptorById.get(settingsPane.pane.id) : undefined
  const settingsPaneTitle = settingsPane
    ? settingsPaneDescriptor?.title ?? settingsPane.pane.name
    : ''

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
      <div data-dialog-item={`admin-addon:${addon.id}`}>
        <ExtensionCard
          icon={firstDescriptor?.icon ?? PackageIcon}
          name={addon.name}
          version={addon.version}
          core={addon.is_core}
          actions={(
            <>
              {globalConfig.length > 0 && (
                <AddonSettingsDialog addonId={addon.id} addonName={addon.name} config={globalConfig} />
              )}
              {canManage && (
                <>
                  <Button variant="secondary" disabled={updating} onClick={handleUpdate}>
                    {updating && <LoadingIndicator size="sm" className="mr-1" />}
                    {updating ? 'Updating...' : 'Update'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    disabled={uninstalling}
                    title="Uninstall"
                    onClick={() => setUninstallOpen(true)}
                  >
                    <Icon icon={TrashIcon} size="sm" className="text-muted-foreground hover:text-destructive" />
                  </Button>
                </>
              )}
            </>
          )}
          description={addon.description}
          meta={(
            <>
              <span className="shrink-0">{paneCount} {paneCount === 1 ? 'pane' : 'panes'}</span>
              {manifestOperations.length > 0 && (
                <span className="shrink-0">{manifestOperations.length} {manifestOperations.length === 1 ? 'operation' : 'operations'}</span>
              )}
              <span className="font-mono shrink-0 min-w-0 truncate">{addon.id}</span>
              {addon.author && (
                <span className="flex items-center gap-1 min-w-0">
                  <Icon icon={UserIcon} size="xs" className="shrink-0" /> {addon.author}
                </span>
              )}
              {repository && (
                <a href={repository} target="_blank" rel="noreferrer"
                  className="flex items-center gap-1 transition-colors hover:text-foreground">
                  <Icon icon={GithubIcon} size="xs" /> {repository.replace(/^https:\/\/(www\.)?/, '')}
                </a>
              )}
            </>
          )}
          panes={panes}
        />
        {manifestOperations.length > 0 && (
          <div className="mt-2 rounded-lg bg-muted/50 p-2">
            <div className="mb-1 flex items-center justify-between gap-2 px-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              <span>Operations</span>
              <span>{manifestOperations.length}</span>
            </div>
            <div className="space-y-0.5">
              {manifestOperations.map((operation, index) => (
                <div
                  key={`${operation.scope}:${operation.pane ?? ''}:${operation.kind}:${operation.name}:${index}`}
                  className="flex items-start justify-between gap-3 rounded px-1 py-1 text-[11px]"
                >
                  <div className="min-w-0">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span className="truncate font-mono text-foreground" title={operation.name}>{operation.name}</span>
                      {operation.title && operation.title !== operation.name && (
                        <span className="truncate text-muted-foreground">· {operation.title}</span>
                      )}
                    </div>
                    {operation.description && (
                      <p className="truncate text-[10px] text-muted-foreground" title={operation.description}>{operation.description}</p>
                    )}
                    {operation.scope === 'pane' && operation.pane && (
                      <p className="truncate font-mono text-[10px] text-muted-foreground" title={operation.pane}>{operation.pane}</p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <span
                      className={cn(
                        'rounded px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide',
                        operation.kind === 'mutation'
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
                      )}
                    >
                      {operation.kind === 'mutation' ? 'Write' : 'Read'}
                    </span>
                    <span
                      className="rounded bg-foreground/5 px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-muted-foreground ring-1 ring-border/60 ring-inset"
                      title={operation.scope === 'pane' && operation.requires_instance === false
                        ? 'Pane operation (kind-only)'
                        : operation.scope === 'pane'
                          ? 'Pane operation (requires an instance)'
                          : undefined}
                    >
                      {operation.scope}
                      {operation.scope === 'pane' && operation.requires_instance !== false ? ' · instance' : ''}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <AddonPaneSettingsDialog
        addonId={addon.id}
        pane={settingsPane?.pane ?? null}
        paneTitle={settingsPaneTitle}
        paneIcon={settingsPaneDescriptor?.icon}
        fields={settingsPane?.fields ?? []}
        open={settingsPane !== null}
        onOpenChange={(open) => { if (!open) setSettingsPane(null) }}
      />

      <Dialog open={uninstallOpen} onOpenChange={setUninstallOpen}>
        <DialogContent showCloseButton={false} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Uninstall {addon.name}?</DialogTitle>
            <DialogDescription>
              This will remove the addon and all its data. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setUninstallOpen(false)} disabled={uninstalling}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              className="w-32"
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

function AddonConfigForm({ addonId, config, onDirtyChange, onSaveReady }: { addonId: string; config: AddonConfigField[]; onDirtyChange: (dirty: boolean) => void; onSaveReady: (fn: () => Promise<unknown>) => void }) {
  const queryClient = useQueryClient()
  const [settings, setSettings] = useState<Record<string, any>>({})
  const [, setIsDirty] = useState(false)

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
      // Keep keys the form does not edit (e.g. `pane_variants`) so saving the
      // config fields does not wipe them.
      const merged: Record<string, any> = { ...savedSettings }
      for (const field of config) {
        merged[field.name] = savedSettings[field.name] ?? field.default
      }
      setSettings(merged)
    }
  }, [savedSettings, config])

  // `useMutation` returns a new result object on every render, so it must not
  // be an effect dependency here: publishing the save callback updates state in
  // the parent dialog, which would re-render this component and re-run the
  // effect forever. Keep the latest mutate/settings in refs and publish once.
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const mutateRef = useRef(mutation.mutateAsync)
  mutateRef.current = mutation.mutateAsync
  useEffect(() => {
    onSaveReady(() => mutateRef.current(settingsRef.current))
  }, [onSaveReady])

  const handleChange = (name: string, value: any) => {
    setSettings(prev => ({ ...prev, [name]: value }))
    setIsDirty(true)
    onDirtyChange(true)
  }

  if (config.length === 0) return null

  return (
    <div className="space-y-3">
      <AddonConfigSections
        fields={config}
        values={settings}
        onChange={handleChange}
        disabled={!isAdmin}
      />
      {!isAdmin && (
        <p className="text-[10px] text-muted-foreground italic">Only admin users can change addon settings.</p>
      )}
    </div>
  )
}

