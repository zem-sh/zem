import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { GithubIcon, PackageIcon, PlusIcon, RefreshCwIcon, Settings01Icon, TrashIcon, UserIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Popover,
  PopoverArrow,
  PopoverContent,
  PopoverFooter,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover'
import { HugeiconsIcon } from '@hugeicons/react'
import { Icon, useRegisteredPanes, type PaneDescriptor } from '@zem-sh/pane'
import { refreshExtensionMeta, useExtensionMeta } from '@/lib/extension-meta'
import { compareStableVersions, githubRepoFromUrl, parseStableTag } from '@/lib/github-releases'
import { addonApi, type AddonMeta } from '@/lib/api'
import { apiFetch } from '@/lib/api-client'
import { registerPanes } from '@/lib/pane-setup'
import { canManageExtensions, installCoreExtension, installExtensionBundle, uninstallExtensionBundle } from '@/lib/platform'
import { useToast } from '@/components/toast-provider'
import { CORE_EXTENSION_ID } from '@/lib/core-extension'
import { LoadingIndicator } from '@/components/loading-indicator'
import { DialogSection } from '../shared'

/** One installed extension: the server addon merged with its host bundle. */
interface ExtensionEntry {
  /** Extension id — the part of a pane id before the last `:`. */
  id: string
  /** The core extension: built into the server, managed by the host only. */
  core: boolean
  /** Display name and version from the server's addon catalog. */
  name?: string
  version?: string
  description?: string
  author?: string
  /** GitHub URL the server addon was installed from. */
  sourceUrl?: string
  /** The server addon is registry-installed (not built in) and can be removed. */
  canManageAddon: boolean
  /** Panes whose bundles are loaded and registered on this host. */
  panes: PaneDescriptor[]
  /** Pane names the server catalog declares that have no loaded bundle here. */
  unregisteredPaneNames: string[]
}

/**
 * Merge the server's addon catalog with the panes registered on this host.
 * The catalog is the installed truth (every user may read it); the registered
 * panes show which bundles this host actually loaded.
 */
function buildExtensions(addons: AddonMeta[], registeredPanes: PaneDescriptor[]): ExtensionEntry[] {
  const byId = new Map<string, ExtensionEntry>()
  for (const addon of addons) {
    byId.set(addon.id, {
      id: addon.id,
      core: addon.is_core,
      name: addon.name,
      version: addon.version,
      description: addon.description,
      author: addon.author,
      sourceUrl: addon.source_url,
      canManageAddon: !addon.is_core && !!addon.source && addon.source !== 'builtin',
      panes: [],
      unregisteredPaneNames: (addon.panes ?? []).map(pane => pane.name),
    })
  }
  for (const pane of registeredPanes) {
    const paneId = pane.id ?? pane.kind
    const separator = paneId.lastIndexOf(':')
    const extId = separator === -1 ? paneId : paneId.slice(0, separator)
    const entry = byId.get(extId) ?? {
      id: extId,
      core: extId === CORE_EXTENSION_ID,
      canManageAddon: false,
      panes: [],
      unregisteredPaneNames: [],
    }
    entry.panes.push(pane)
    // A registered pane is no longer "declared but not loaded".
    const kind = separator === -1 ? paneId : paneId.slice(separator + 1)
    entry.unregisteredPaneNames = entry.unregisteredPaneNames.filter(name => name !== kind)
    byId.set(extId, entry)
  }
  return Array.from(byId.values())
    .sort((a, b) => (a.core === b.core ? a.id.localeCompare(b.id) : a.core ? -1 : 1))
}

/** True when `a` is an older release than `b` (non-semver falls back to inequality). */
function isOlder(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false
  const va = parseStableTag(a)
  const vb = parseStableTag(b)
  if (va && vb) return compareStableVersions(va, vb) < 0
  return a !== b
}

function stripV(version: string): string {
  return version.replace(/^v/, '')
}

interface ExtensionGroupProps {
  ext: ExtensionEntry
  canManage: boolean
  onUpdate: (ext: ExtensionEntry) => void
  onUninstall: (ext: ExtensionEntry) => void
  updating: boolean
  uninstalling: boolean
  onOpenPaneSettings: (paneId: string) => void
}

/** One extension: a group header (name, version, actions) over a details box. */
function ExtensionGroup({ ext, canManage, onUpdate, onUninstall, updating, uninstalling, onOpenPaneSettings }: ExtensionGroupProps) {
  const meta = useExtensionMeta(ext.id)
  // Installed version: the host bundle's manifest when the bundle is loaded,
  // the server catalog's version otherwise. The newest GitHub release of the
  // repository it points at is the update target.
  const installedVersion = meta?.version ?? ext.version
  const updateAvailable = isOlder(installedVersion, meta?.githubVersion)
  const repository = githubRepoFromUrl(ext.sourceUrl) ?? githubRepoFromUrl(meta?.repositoryUrl)
  const canUpdate = updateAvailable && canManage && (ext.core || repository !== null)
  const paneCount = ext.panes.length + ext.unregisteredPaneNames.length

  return (
    <div>
      {/* Group header, mirroring the pane-settings group title row. */}
      <div className="flex items-center gap-2 p-2">
        <Icon icon={ext.panes[0]?.icon ?? PackageIcon} size="sm" className="shrink-0 text-muted-foreground" />
        <span className="text-xs font-medium text-foreground truncate">{ext.name ?? ext.id}</span>
        {installedVersion && (
          <span className="text-[10px] text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded-md shrink-0">
            v{stripV(installedVersion)}
          </span>
        )}
        {ext.core && <span className="text-[10px] text-muted-foreground shrink-0">core</span>}
        {updateAvailable && meta?.githubVersion && (
          meta.githubReleaseUrl ? (
            <a href={meta.githubReleaseUrl} target="_blank" rel="noreferrer"
              className="text-[10px] text-amber-800 dark:text-amber-400 bg-amber-400/10 px-1.5 py-0.5 rounded-md transition-colors hover:bg-amber-400/20 shrink-0">
              update available · v{meta.githubVersion}
            </a>
          ) : (
            <span className="text-[10px] text-amber-800 dark:text-amber-400 bg-amber-400/10 px-1.5 py-0.5 rounded-md shrink-0">
              update available · v{meta.githubVersion}
            </span>
          )
        )}
        {canManage && (canUpdate || ext.canManageAddon) && (
          <div className="ml-auto flex items-center gap-1 shrink-0">
            {canUpdate && (
              <Button variant="outline" size="sm" disabled={updating} onClick={() => onUpdate(ext)} className="h-7 text-xs">
                {updating && <LoadingIndicator size="sm" className="mr-1" />}
                {updating ? 'Updating...' : 'Update'}
              </Button>
            )}
            {ext.canManageAddon && (
              <Button variant="ghost" size="icon-xs" disabled={uninstalling} title="Uninstall" onClick={() => onUninstall(ext)}>
                <HugeiconsIcon icon={TrashIcon} className="size-3 text-muted-foreground hover:text-destructive" />
              </Button>
            )}
          </div>
        )}
      </div>
      {(meta?.description ?? ext.description) && (
        <p className="px-2 pb-2 text-[11px] text-muted-foreground line-clamp-2">
          {meta?.description ?? ext.description}
        </p>
      )}

      {/* Extension details — the compact meta line. */}
      <div className="flex items-center gap-3 flex-wrap text-[10px] text-muted-foreground px-2 pb-2">
        <span className="shrink-0">{paneCount} {paneCount === 1 ? 'pane' : 'panes'}</span>
        <span className="font-mono shrink-0 min-w-0 truncate">{ext.id}</span>
        {(meta?.author ?? ext.author) && (
          <span className="flex items-center gap-1 min-w-0">
            <Icon icon={UserIcon} size="xs" className="shrink-0" /> {meta?.author ?? ext.author}
          </span>
        )}
        {meta?.license && <span className="shrink-0">{meta.license}</span>}
        {meta?.repositoryUrl && (
          <a href={meta.repositoryUrl} target="_blank" rel="noreferrer"
            className="flex items-center gap-1 transition-colors hover:text-foreground">
            <Icon icon={GithubIcon} size="xs" /> {meta.repositoryUrl.replace(/^https:\/\/(www\.)?/, '')}
          </a>
        )}
        {meta?.homepageUrl && meta.homepageUrl !== meta.repositoryUrl && (
          <a href={meta.homepageUrl} target="_blank" rel="noreferrer"
            className="transition-colors hover:text-foreground">
            Homepage
          </a>
        )}
      </div>

      {/* Panes in their own box. */}
      <div className="grid grid-cols-2 xl:grid-cols-3 gap-1.5">
        {ext.panes.map(pane => (
          <button
            key={pane.id ?? pane.kind}
            type="button"
            title={pane.description}
            onClick={() => onOpenPaneSettings(pane.id ?? pane.kind)}
            className="flex items-center gap-2 rounded-md p-3 bg-secondary text-left transition-colors cursor-pointer hover:bg-secondary/80"
          >
            <Icon icon={pane.icon} size="lg" className="shrink-0 text-muted-foreground" />
            <span className="text-xs text-foreground truncate flex-1">{pane.title}</span>
            {pane.settingsSchema && (
              <Icon icon={Settings01Icon} size="lg" className="shrink-0 text-muted-foreground" />
            )}
          </button>
        ))}
        {ext.unregisteredPaneNames.map(name => (
          <div
            key={name}
            title="The server provides this pane, but its extension bundle is not loaded on this host"
            className="flex items-center gap-2 rounded-md border border-dashed border-border px-2 py-1.5 opacity-60"
          >
            <Icon icon={PackageIcon} size="sm" className="shrink-0 text-muted-foreground" />
            <span className="text-xs text-muted-foreground truncate flex-1">{name}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Split `owner/repo@version` into its parts. */
function parseSource(input: string): { repo: string; tag?: string } {
  const at = input.indexOf('@')
  if (at === -1) return { repo: input }
  return { repo: input.slice(0, at), tag: input.slice(at + 1) || undefined }
}

export function ExtensionsSettings({ onOpenPaneSettings }: { onOpenPaneSettings: (paneId: string) => void }) {
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const [installOpen, setInstallOpen] = useState(false)
  const [installSource, setInstallSource] = useState('')
  const [installing, setInstalling] = useState(false)
  const [updatingId, setUpdatingId] = useState<string | null>(null)
  const [uninstallTarget, setUninstallTarget] = useState<ExtensionEntry | null>(null)
  const [uninstalling, setUninstalling] = useState(false)

  // The server's addon catalog is the installed truth; every user may read it.
  const { data: addons = [], isPending } = useQuery({
    queryKey: ['addons'],
    queryFn: () => addonApi.listInstalled(),
  })
  const registeredPanes = useRegisteredPanes()
  const extensions = useMemo(() => buildExtensions(addons, registeredPanes), [addons, registeredPanes])

  // Install/update/uninstall are admin operations on the server, paired with
  // host-side bundle management.
  const { data: currentUser } = useQuery({
    queryKey: ['current-user'],
    queryFn: async () => {
      const res = await apiFetch<{ data: { role: string } }>('/api/user/info')
      return res.data
    },
    staleTime: 60_000,
  })
  const canManage = currentUser?.role === 'admin' && canManageExtensions()

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ['addons'] })
    for (const ext of extensions) refreshExtensionMeta(ext.id)
  }

  /**
   * Install from a GitHub source (`owner/repo` or `owner/repo@version`): the
   * server installs the addon (resolving the release) and the host installs
   * the matching extension bundle, so the panes work immediately.
   */
  const handleInstall = async () => {
    const input = installSource.trim()
    if (!input || installing) return
    setInstalling(true)
    try {
      const installed = await addonApi.install(input)
      const { repo, tag } = parseSource(input)
      let bundleError: string | null = null
      if (canManageExtensions()) {
        try {
          await installExtensionBundle(repo, tag ?? installed?.version)
        } catch (e: any) {
          bundleError = e?.message || 'the extension bundle could not be installed on this host'
        }
      } else {
        bundleError = 'this host cannot download extension bundles'
      }
      queryClient.invalidateQueries({ queryKey: ['addons'] })
      if (installed?.id) refreshExtensionMeta(installed.id)
      await registerPanes()
      showToast({
        title: 'Extension installed',
        description: bundleError
          ? `${installed?.id ?? input} installed on the server, but ${bundleError}.`
          : `${installed?.id ?? input} installed from ${input}`,
        status: bundleError ? 'error' : 'success',
      })
      setInstallOpen(false)
      setInstallSource('')
    } catch (e: any) {
      showToast({
        title: 'Install failed',
        description: e?.message || 'Could not install the extension',
        status: 'error',
      })
    } finally {
      setInstalling(false)
    }
  }

  /**
   * Update to the newest GitHub release: the server addon updates first (and
   * reports the version it resolved), then the host bundle is installed at
   * that same version. The core addon is built into the server — the host
   * bundle alone is reinstalled there.
   */
  const handleUpdate = async (ext: ExtensionEntry) => {
    setUpdatingId(ext.id)
    try {
      let version: string | undefined
      if (ext.core) {
        await installCoreExtension()
      } else {
        const updated = await addonApi.update(ext.id)
        version = updated?.version
        const repository = githubRepoFromUrl(ext.sourceUrl)
        if (repository && canManageExtensions()) {
          await installExtensionBundle(repository, version)
        }
      }
      queryClient.invalidateQueries({ queryKey: ['addons'] })
      refreshExtensionMeta(ext.id)
      await registerPanes()
      showToast({
        title: 'Extension updated',
        description: `${ext.name ?? ext.id} updated${version ? ` to ${version}` : ' from GitHub releases'}`,
        status: 'success',
      })
    } catch (e: any) {
      showToast({
        title: 'Update failed',
        description: e?.message || `Could not update ${ext.name ?? ext.id}`,
        status: 'error',
      })
    } finally {
      setUpdatingId(null)
    }
  }

  /** Remove the addon from the server and its bundle from the host. */
  const handleUninstall = async () => {
    if (!uninstallTarget) return
    const target = uninstallTarget
    setUninstalling(true)
    try {
      await addonApi.uninstall(target.id)
      if (canManageExtensions()) {
        await uninstallExtensionBundle(target.id)
      }
      queryClient.invalidateQueries({ queryKey: ['addons'] })
      await registerPanes()
      showToast({
        title: 'Extension uninstalled',
        description: `${target.name ?? target.id} has been removed`,
        status: 'success',
      })
      setUninstallTarget(null)
    } catch (e: any) {
      showToast({
        title: 'Uninstall failed',
        description: e?.message || `Could not uninstall ${target.name ?? target.id}`,
        status: 'error',
      })
    } finally {
      setUninstalling(false)
    }
  }

  return (
    <>
      <DialogSection
        title="EXTENSIONS"
        description="Extensions provide panes and are installed from a GitHub repository's releases."
        className="p-1"
        loading={isPending}
        actions={
          canManage && (
            <>
              <Button variant="ghost" size="icon-sm" onClick={handleRefresh} title="Refresh extensions">
                <HugeiconsIcon icon={RefreshCwIcon} className="size-3.5" />
              </Button>
              <Popover open={installOpen} onOpenChange={setInstallOpen}>
                <PopoverTrigger>
                  <Button variant="ghost">
                    <HugeiconsIcon icon={PlusIcon} className="size-3.5 mr-1" /> Install
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-80 p-0 gap-0">
                  <PopoverArrow />
                  <PopoverHeader className="flex-row items-center justify-between border-b border-border p-2.5">
                    <PopoverTitle>Install Extension</PopoverTitle>
                  </PopoverHeader>
                  <div className="p-3 space-y-3">
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">GitHub repository</Label>
                      <Input
                        value={installSource}
                        onChange={(e) => setInstallSource(e.target.value)}
                        placeholder="owner/repo"
                        className="h-7 text-xs"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleInstall()
                        }}
                      />
                      <p className="text-[10px] text-muted-foreground">
                        owner/repo or owner/repo@version — installs the server addon and the pane bundle from its releases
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
                      {installing && <LoadingIndicator size="sm" className="mr-1" />}
                      {installing ? 'Installing...' : 'Install'}
                    </Button>
                  </PopoverFooter>
                </PopoverContent>
              </Popover>
            </>
          )
        }
      >
        {extensions.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-4">No extensions installed.</p>
        ) : (
          extensions.map(ext => (
            <ExtensionGroup
              key={ext.id}
              ext={ext}
              canManage={canManage}
              updating={updatingId === ext.id}
              uninstalling={uninstallTarget?.id === ext.id && uninstalling}
              onUpdate={handleUpdate}
              onUninstall={setUninstallTarget}
              onOpenPaneSettings={onOpenPaneSettings}
            />
          ))
        )}
      </DialogSection>

      <Dialog open={uninstallTarget !== null} onOpenChange={open => !open && setUninstallTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Uninstall {uninstallTarget?.name ?? uninstallTarget?.id}?</DialogTitle>
            <DialogDescription>
              This will remove the extension and all its data. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUninstallTarget(null)} disabled={uninstalling}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleUninstall} disabled={uninstalling}>
              {uninstalling && <LoadingIndicator size="sm" className="mr-1" />}
              {uninstalling ? 'Uninstalling...' : 'Uninstall'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
