import { useEffect, useMemo, useState, useCallback, useDeferredValue, useRef, type KeyboardEvent, type ReactNode } from "react"
import {
  Command,
  CommandCollection,
  CommandDialog,
  CommandDialogPopup,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command"
import { useCommandPaletteStore } from "@/store/command-palette-store"
import { useDialogStore } from "@/store/dialog-store"
import { useLayoutStore, getActiveColumns, getActivePanes } from "@/store/layout-store"
import { paneRegistry, useRegisteredPanes } from "@zem-sh/pane"
import { resolvePaneTitle } from "@/lib/pane-title"
import { useSidebar } from "@/components/ui/sidebar"
import { useSettingsStore } from "@/store/settings-store"
import { useZenModeStore } from "@/store/zen-mode-store"
import { addonCache } from "@/store/addon-cache"
import { useLaunchPresetStore, type LaunchPreset } from "@/store/launch-preset-store"
import { useConnectionStore } from "@/store/connection-store"
import { addonApi, actionApi, presetApi, queryApi, mutationApi } from "@/lib/api"
import { useToast } from "@/components/toast-provider"
import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api-client'
import { getKeybindingEngine } from "@/lib/keybinding-init"
import { useRegistrySnapshot, formatChord } from "@zem-sh/keybinding"
import { createProject, updateProject, deleteProject, createPane, deletePane, updatePane, updateTab, movePaneToTab, useDeleteTab } from "@/lib/queries"
import { shouldSkipLastTabConfirm } from '@/lib/confirm-dialog'
import { ProjectToolsDialog } from "@/components/dialog"
import { ProjectSettingsDialog } from "@/components/dialog"
import { AdminDialog } from "@/components/dialog/admin-dialog"
import { PaneLaunchDialog } from "@/components/dialog/pane-launch-dialog"
import {
  ArrowUpFromLine,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  FolderKanban,
  Settings,
  Keyboard,
  Sparkles,
  Info,
  SquareSplitHorizontal,
  PanelRightClose,
  Plus,
  X,
  FolderTree,
  LayoutGrid,
  Pencil,
  Trash2,
  Play,
  Terminal,
  Zap,
  Database,
  Layers,
  Focus,
  Check,
  ToggleLeft,
  ToggleRight,
  Monitor,
  Sun,
  Moon,
  Palette,
  AlignLeft,
  GripHorizontal,
  RectangleHorizontal,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { renderIconOrEmoji } from "@/lib/pane-icons"
import { useTheme } from './theme-provider'
import { useThemeVariantStore } from '@/store/theme-store'
import { themeVariants } from '@/lib/theme'

// ─── Types ────────────────────────────────────────────────────────────────────

interface CommandItemData {
  kind: "action" | "submenu"
  value: string
  searchTerms: string[]
  title: ReactNode
  description?: string
  icon: ReactNode
  shortcut?: string
  badge?: string
  run: () => void
}

interface PaletteAddonAction {
  addonId: string
  addonName: string
  id: string
  title: string
  description: string
  icon: string
  requiresWrite: boolean
  uiAction?: { type?: 'click' | 'select'; command?: string; current_value?: string; options?: Array<{ value: string; label: string }> }
  location?: string
  executable?: boolean
}

interface CommandGroupData {
  value: string
  label: string
  items: CommandItemData[]
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const normalizeSearch = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ")

/** Extract searchable text from a pane's extra data so named state (e.g. saved
 *  notes, connections, directories) is discoverable in the command palette. */
function extractPaneExtraSearchTerms(extra?: Record<string, unknown> | null): string[] {
  if (!extra || typeof extra !== 'object') return []
  const terms: string[] = []

  // Notes pane: saved note name and directory
  const notes = extra.notes as Record<string, unknown> | undefined
  if (notes && typeof notes === 'object') {
    if (typeof notes.noteName === 'string' && notes.noteName.trim()) {
      terms.push(notes.noteName.trim())
    }
    if (typeof notes.directory === 'string' && notes.directory.trim()) {
      const last = notes.directory.split('/').pop() ?? ''
      if (last) terms.push(last)
      terms.push(notes.directory)
    }
  }

  // Explorer pane: connection label and current path
  const explorer = extra.explorer as Record<string, unknown> | undefined
  if (explorer && typeof explorer === 'object') {
    if (typeof explorer.path === 'string' && explorer.path.trim()) {
      const last = explorer.path.split('/').pop() ?? ''
      if (last) terms.push(last)
    }
  }

  // Generic: any string values from extra (up to reasonable depth)
  const walk = (obj: unknown, depth: number) => {
    if (depth > 2 || !obj || typeof obj !== 'object') return
    for (const value of Object.values(obj)) {
      if (typeof value === 'string' && value.length > 1 && value.length < 120) {
        const trimmed = value.trim()
        if (trimmed && !terms.includes(trimmed)) terms.push(trimmed)
      } else if (typeof value === 'object' && value !== null) {
        walk(value, depth + 1)
      }
    }
  }
  walk(extra, 0)

  // Deduplicate and normalize
  return [...new Set(terms.map(t => normalizeSearch(t)).filter(Boolean))]
}

// The palette moves DOM focus into its search input, so the pane the user was
// writing in loses its caret. Remember the last element inside a pane that had
// focus, so closing the palette can hand the caret back.
let lastPaneFocus: HTMLElement | null = null

function trackPaneFocus(): () => void {
  const onFocusIn = (event: FocusEvent) => {
    const target = event.target
    if (target instanceof HTMLElement && target.closest('[data-pane-id]')) {
      lastPaneFocus = target
    }
  }
  document.addEventListener('focusin', onFocusIn)
  return () => document.removeEventListener('focusin', onFocusIn)
}

function filterGroups(groups: CommandGroupData[], query: string): CommandGroupData[] {
  const actionsOnly = query.trimStart().startsWith('>')
  const normalized = normalizeSearch(actionsOnly ? query.trimStart().slice(1) : query)
  const source = actionsOnly
    ? groups.filter(group => !['projects', 'panes'].includes(group.value))
    : groups
  if (!normalized) return source

  // Split the query into words; every word must match at least one search
  // term. E.g. "theme light" matches an item with terms ["theme", "light"].
  const queryWords = normalized.split(/\s+/).filter(Boolean)
  const matched = source
    .flatMap(g => g.items)
    .filter(item =>
      queryWords.every(word =>
        item.searchTerms.some(t => normalizeSearch(t).includes(word)),
      ),
    )
  return matched.length > 0
    ? [{ value: 'results', label: 'Results', items: matched }]
    : []
}

// ─── Component ────────────────────────────────────────────────────────────────

export function CommandPalette() {
  const open = useCommandPaletteStore((s) => s.open)
  const setOpen = useCommandPaletteStore((s) => s.setOpen)
  const [toolsOpen, setToolsOpen] = useState(false)
  const [toolsTab, setToolsTab] = useState<'tasks' | 'env'>('tasks')
  const [wsSettingsOpen, setWsSettingsOpen] = useState(false)
  const [wsSettingsData, setWsSettingsData] = useState<{ wsId: number; wsName: string }>({
    wsId: 0, wsName: '',
  })
  const [launchKind, setLaunchKind] = useState<string | null>(null)
  const [adminOpen, setAdminOpen] = useState(false)

  useEffect(() => trackPaneFocus(), [])

  // Closing the palette returns the caret to where the user was writing. Only
  // when closing left focus on the page body: a dialog opened from the palette
  // keeps its own focus.
  useEffect(() => {
    if (open) return
    const previous = lastPaneFocus
    if (!previous || !previous.isConnected) return
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement
      if (previous.isConnected && (active === null || active === document.body)) {
        previous.focus()
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [open])

  // Cmd+P is now handled by the root handler via the centralized shortcuts registry

  return (
    <>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandPaletteDialog
          onOpenTools={(tab) => { setToolsTab(tab); setToolsOpen(true) }}
          onOpenWsSettings={(wsId, wsName) => {
            setWsSettingsData({ wsId, wsName })
            setWsSettingsOpen(true)
          }}
          onOpenAdmin={() => {
            setOpen(false)
            setAdminOpen(true)
          }}
          onOpenLaunch={(kind) => {
            setOpen(false)
            setLaunchKind(kind)
          }}
        />
      </CommandDialog>
      <AdminDialog
        open={adminOpen}
        onOpenChange={setAdminOpen}
        serverAddress={useConnectionStore.getState().getActiveServer()?.address ?? ''}
        serverUuid={useConnectionStore.getState().getActiveServer()?.uuid ?? ''}
      />
      <ProjectToolsDialog open={toolsOpen} onOpenChange={setToolsOpen} tab={toolsTab} />
      <ProjectSettingsDialog
        open={wsSettingsOpen}
        onOpenChange={setWsSettingsOpen}
        projectId={wsSettingsData.wsId}
        projectName={wsSettingsData.wsName}
      />
      <PaneLaunchDialog
        open={launchKind !== null}
        onOpenChange={(o) => { if (!o) setLaunchKind(null) }}
        kind={launchKind ?? ''}
      />
    </>
  )
}

function CommandPaletteDialog({
  onOpenTools,
  onOpenWsSettings,
  onOpenAdmin,
  onOpenLaunch,
}: {
  onOpenTools: (tab: 'tasks' | 'env') => void
  onOpenWsSettings: (wsId: number, wsName: string) => void
  onOpenAdmin: () => void
  onOpenLaunch: (kind: string) => void
}) {
  const open = useCommandPaletteStore((s) => s.open)
  const setOpen = useCommandPaletteStore((s) => s.setOpen)

  useEffect(() => {
    return () => {
      setOpen(false)
    }
  }, [setOpen])

  if (!open) return null

  return <CommandPaletteContent onOpenTools={onOpenTools} onOpenWsSettings={onOpenWsSettings} onOpenAdmin={onOpenAdmin} onOpenLaunch={onOpenLaunch} />
}

function CommandPaletteContent({
  onOpenTools,
  onOpenWsSettings,
  onOpenAdmin,
  onOpenLaunch,
}: {
  onOpenTools: (tab: 'tasks' | 'env') => void
  onOpenWsSettings: (wsId: number, wsName: string) => void
  onOpenAdmin: () => void
  onOpenLaunch: (kind: string) => void
}) {
  const setOpen = useCommandPaletteStore((s) => s.setOpen)
  const navigationRequest = useCommandPaletteStore((s) => s.navigationRequest)
  const clearNavigationRequest = useCommandPaletteStore((s) => s.clearNavigationRequest)
  const [query, setQuery] = useState("")
  const deferredQuery = useDeferredValue(query)
  const { toggleSidebar } = useSidebar()
  const { showToast } = useToast()
  const setSettingsOpen = useSettingsStore((s) => s.setSettingsOpen)
  const setSettingsTab = useSettingsStore((s) => s.setSettingsTab)
  const { theme, setTheme } = useTheme()
  const themeVariant = useThemeVariantStore(s => s.variant)
  const setThemeVariant = useThemeVariantStore(s => s.setVariant)
  const launchPresets = useLaunchPresetStore((s) => s.presets)
  // Rebuild the pane commands when panes register late (core extension install).
  const registeredPanes = useRegisteredPanes()
  const workspaceId = useConnectionStore((s) => s.activeWorkspace?.workspaceId)
  const deleteTab = useDeleteTab()

  // Whether the current user has server-admin role — gates the "Admin settings" item.
  const { data: currentUser } = useQuery({
    queryKey: ['current-user'],
    queryFn: async () => {
      const res = await apiFetch<{ data: { role: string } }>('/api/user/info')
      return res.data
    },
    enabled: !!workspaceId,
    staleTime: 300_000,
  })
  const isAdmin = currentUser?.role === 'admin'
  const [addonOperations, setAddonOperations] = useState<Array<{ name: string; title?: string; kind: 'query' | 'mutation'; description: string; pane: string; addonId: string }>>([])
  const [addonActions, setAddonActions] = useState<PaletteAddonAction[]>([])
  const [serverPresets, setServerPresets] = useState<string[]>([])
  const [catalogVersion, setCatalogVersion] = useState(0)
  // Pane ids in a stable, comparable form. The registry hands out a fresh
  // snapshot whenever a pane re-registers, so depending on the array itself
  // would refetch the catalog for no reason.
  const paneKindsKey = registeredPanes.map((pane) => pane.id).join('|')

  const {
    projects,
    focusedWs,
    focusedPaneId,
    focusPaneById,
    selectProject,
    toggleOverview,
    movePaneUp,
    movePaneDown,
    movePaneLeft,
    movePaneRight,
  } = useLayoutStore()

  // Load the complete addon catalog while the palette is open. Pane operations are
  // loaded from every registered pane kind; actions are loaded independently so
  // hidden/disabled status-bar actions are still discoverable here.
  useEffect(() => {
    let cancelled = false
    const safe = <T,>(promise: Promise<T>, fallback: T) => promise.catch(() => fallback)
    const paneKinds = paneKindsKey ? paneKindsKey.split('|') : []
    Promise.all([
      safe(addonCache.loadAll().then(async () => {
        const operations = await Promise.all(
          paneKinds.map(paneKind => addonCache.getOperationsForKind(paneKind)),
        )
        return operations.flat()
      }), []),
      safe(addonApi.getAllActions(workspaceId), {}),
      safe(actionApi.getPositionsFlat(), []),
      safe(presetApi.list(), []),
      safe(addonApi.listInstalled(), []),
    ]).then(([operations, rawActions, positions, presets, installedAddons]) => {
      if (cancelled) return
      const positionMap = new Map(
        positions.map(position => [`${position.addon_id}::${position.item_id}`, position]),
      )
      const addonNames = new Map((installedAddons as any[]).map(addon => [addon.id, addon.name]))
      const actions: PaletteAddonAction[] = Object.entries(rawActions as Record<string, any[]>).flatMap(([addonId, values]) =>
        values.map(action => {
          const position = positionMap.get(`${addonId}::${action.id}`)
          return {
            addonId,
            addonName: addonNames.get(addonId) ?? addonId,
            id: action.id,
            title: position?.title || action.id.replace(/[-_]/g, ' '),
            description: position?.description || 'Addon action',
            icon: position?.icon || '',
            requiresWrite: Boolean(action.requires_write),
            uiAction: action.ui_action,
            location: position?.location,
            executable: Boolean(action.executable),
          }
        }),
      )
      setAddonOperations(Array.from(new Map((operations as any[]).map(operation => [
        `${operation.addonId}:${operation.name}:${operation.pane}`,
        operation,
      ])).values()))
      setAddonActions(actions)
      setServerPresets(presets as string[])
    }).catch(() => {
      if (!cancelled) {
        setAddonOperations([])
        setAddonActions([])
        setServerPresets([])
      }
    })

    return () => { cancelled = true }
  }, [workspaceId, catalogVersion, paneKindsKey])

  // Rebuild the catalog only when its membership can change: addons
  // installed/updated/uninstalled, or action positions edited. Status updates
  // (`addon_action_updated`) arrive continuously and do not change the catalog,
  // so refreshing on them would keep the palette refetching in a loop.
  useEffect(() => {
    const refresh = () => {
      addonCache.invalidate()
      setCatalogVersion(version => version + 1)
    }
    window.addEventListener('action_positions_changed', refresh)
    window.addEventListener('addon_list_changed', refresh)
    return () => {
      window.removeEventListener('action_positions_changed', refresh)
      window.removeEventListener('addon_list_changed', refresh)
    }
  }, [])

  const inputRef = useRef<HTMLInputElement>(null)
  const keybindingEngine = getKeybindingEngine()
  const { bindings } = useRegistrySnapshot(keybindingEngine.registry)

  useEffect(() => {
    if (!navigationRequest || !inputRef.current) return
    const key = navigationRequest.direction === 'next' ? 'ArrowDown' : 'ArrowUp'
    const synthetic = new globalThis.KeyboardEvent('keydown', { key, bubbles: true })
    inputRef.current.dispatchEvent(synthetic)
    clearNavigationRequest()
  }, [navigationRequest, clearNavigationRequest])

  // ── Build groups ──────────────────────────────────────────────────────────

  const groups = useMemo<CommandGroupData[]>(() => {
    const result: CommandGroupData[] = []
    const bindingShortcut = (id: string) => {
      const binding = bindings.find(candidate => candidate.id === id)
      return binding?.keys.map(chord => formatChord(chord).join('')).join(' › ')
    }
    const launchPane = async (kind: string, params: Record<string, unknown>, name: string) => {
      const state = useLayoutStore.getState()
      const project = state.projects[state.focusedWs]
      const tab = project?.tabs.find(t => t.id === (project.focusedTabId ?? project.tabs[0]?.id)) ?? project?.tabs[0]
      if (!project || !tab) return
      const created = await createPane({
        tab_id: tab.id,
        kind,
        name,
        width: 0.5,
        extra: JSON.stringify({ launch: params }),
      })
      useLayoutStore.getState().focusNewPane(project.id, 0, 0, created.id)
    }

    const presetItems: CommandItemData[] = launchPresets.map((preset: LaunchPreset) => ({
      kind: 'action',
      value: `launch-preset:${preset.id}`,
      searchTerms: [preset.name, preset.kind, 'preset', 'launch', 'open pane'],
      title: preset.name,
      description: `Open ${paneRegistry.getTitle(preset.kind)} with saved parameters`,
      icon: (() => {
        const Icon = paneRegistry.getIcon(preset.kind)
        return Icon ? <Icon className="size-4 text-muted-foreground/80" /> : <Layers className="size-4 text-muted-foreground/80" />
      })(),
      badge: 'Preset',
      run: () => {
        launchPane(preset.kind, preset.params, preset.name).catch(() => showToast({ title: 'Could not open preset', status: 'error' }))
        setOpen(false)
      },
    }))

    // Addon actions render two ways: plain click actions appear once, while
    // list-select actions (e.g. the notes addon's saved-note list) expand into
    // one item per option so every list member is directly launchable from the
    // palette.
    const runAddonAction = async (action: PaletteAddonAction, params: Record<string, unknown>) => {
      try {
        const state = useLayoutStore.getState()
        const result = await addonApi.execute(action.addonId, action.id, params, state.focusedPaneId ?? undefined)
        if (!result.success && result.error) {
          showToast({ title: `${action.title} failed`, description: result.error.message, status: 'error' })
        } else if ((result.data as { focus_pane_id?: number } | null)?.focus_pane_id) {
          const data = result.data as { focus_pane_id: number; params?: Record<string, unknown> }
          useLayoutStore.getState().focusPaneById(data.focus_pane_id)
          if (data.params) {
            window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId: data.focus_pane_id, action: 'params', params: data.params } }))
          }
        } else if ((result.data as { open_pane?: string } | null)?.open_pane) {
          const actionResult = result.data as { open_pane: string; params?: Record<string, unknown> }
          // Server already checked for a matching pane — create new.
          window.dispatchEvent(new CustomEvent('pane:new-tile', { detail: { kind: actionResult.open_pane, params: actionResult.params } }))
        } else {
          showToast({ title: action.title, description: `Completed · ${action.addonName}`, status: 'success', duration: 2500 })
        }
      } catch (error) {
        showToast({ title: `${action.title} failed`, description: String(error), status: 'error' })
      }
    }

    const actionItems: CommandItemData[] = addonActions.flatMap(action => {
      const icon = action.icon
        ? <span className="size-4 shrink-0">{renderIconOrEmoji(action.icon, <Zap className="size-4" />)}</span>
        : <Zap className="size-4 text-muted-foreground/80" />
      const isSelect = action.uiAction?.type === 'select'
      const options = isSelect ? (action.uiAction?.options ?? []) : []

      if (isSelect && options.length > 0) {
        // List-select action: one palette item per option.
        return options.map(option => ({
          kind: 'action' as const,
          value: `addon-action-select:${action.addonId}:${action.id}:${option.value}`,
          searchTerms: [option.label, action.title, action.description, action.id, action.addonId, 'addon', 'action', 'open', 'list'],
          title: option.label,
          description: `${action.title} · ${action.addonName}`,
          icon,
          badge: 'Open',
          run: () => {
            runAddonAction(action, { format: option.value, name: option.label })
            setOpen(false)
          },
        }))
      }

      // A select with no options yet (e.g. before the addon has refreshed its
      // list) is not actionable; plain click actions render as-is.
      if (!action.executable || isSelect) return []
      return [{
        kind: 'action' as const,
        value: `addon-action:${action.addonId}:${action.id}`,
        searchTerms: [action.title, action.description, action.id, action.addonId, 'addon', 'action', action.requiresWrite ? 'write' : 'read'],
        title: action.title,
        description: `${action.description || 'Addon action'} · ${action.addonName}${action.location ? ` · ${action.location}` : ''}`,
        icon,
        badge: action.requiresWrite ? 'Write' : 'Read',
        run: () => {
          runAddonAction(action, {})
          setOpen(false)
        },
      }]
    })

    // ── Actions group ────────────────────────────────────────────────────
    const paneActions: CommandItemData[] = registeredPanes.map(p => ({
      kind: "action",
      value: `new-${p.id}-pane`,
      searchTerms: [`new ${p.title.toLowerCase()} pane`, `new ${p.title.toLowerCase()} tile`, p.title.toLowerCase(), `add ${p.title.toLowerCase()}`],
      title: `New ${p.title} pane`,
      description: p.description ?? `Add a ${p.title.toLowerCase()} pane`,
      icon: <p.icon className="size-4 text-muted-foreground/80" />,
      run: () => {
        window.dispatchEvent(new CustomEvent('pane:new-tile', { detail: { kind: p.id } }))
        setOpen(false)
      },
    }))

    const paneSplitDownActions: CommandItemData[] = registeredPanes.map(p => ({
      kind: "action",
      value: `split-${p.id}-down`,
      searchTerms: [`split ${p.title.toLowerCase()} down`, `new ${p.title.toLowerCase()} split`, p.title.toLowerCase(), `split down`],
      title: `New ${p.title} pane (split down)`,
      description: `Split focused pane down with ${p.title.toLowerCase()}`,
      icon: <SquareSplitHorizontal className="size-4 text-muted-foreground/80" />,
      run: () => {
        window.dispatchEvent(new CustomEvent('pane:split-down', { detail: { kind: p.id } }))
        setOpen(false)
      },
    }))

    const paneRightActions: CommandItemData[] = registeredPanes.map(p => ({
      kind: "action",
      value: `new-${p.id}-right`,
      searchTerms: [`new ${p.title.toLowerCase()} to the right`, `new ${p.title.toLowerCase()} beside`, `${p.title.toLowerCase()} side`, `new column`],
      title: `New ${p.title} pane (to the right)`,
      description: `Insert a new column to the right of the focused pane`,
      icon: <ArrowRight className="size-4 text-muted-foreground/80" />,
      run: () => {
        window.dispatchEvent(new CustomEvent('pane:new-tile-right', { detail: { kind: p.id } }))
        setOpen(false)
      },
    }))

    // Move-focused-pane-to-tab: one item per other tab in the focused project.
    const moveToTabActions: CommandItemData[] = (() => {
      const project = projects[focusedWs]
      if (!project || !focusedPaneId) return []
      const sourceTabId = project.tabs.find(t => t.panes.some(p => p.id === focusedPaneId))?.id
      return project.tabs
        .filter(t => t.id !== sourceTabId)
        .map(t => ({
          kind: 'action' as const,
          value: `move-pane-to-tab:${t.id}`,
          searchTerms: ['move pane to tab', `move to ${t.name}`, t.name, 'move pane', 'reassign pane', 'relocate pane'],
          title: `Move pane to ${t.name}`,
          description: `Move focused pane to the "${t.name}" tab`,
          icon: <FolderTree className="size-4 text-muted-foreground/80" />,
          run: () => {
            const s = useLayoutStore.getState()
            if (s.focusedPaneId) movePaneToTab(s.focusedPaneId, t.id).catch(() => { })
            setOpen(false)
          },
        }))
    })()

    const actions: CommandItemData[] = [
      // Project commands
      {
        kind: "action",
        value: "new-project",
        searchTerms: ["new project", "create project", "add project"],
        title: "New project",
        description: "Create a new project",
        icon: <Plus className="size-4 text-muted-foreground/80" />,
        run: () => {
          createProject(`untitled ${projects.length + 1}`).catch(() => { })
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "rename-project",
        searchTerms: ["rename project", "change project name"],
        title: "Rename project",
        description: "Rename the current project",
        icon: <Pencil className="size-4 text-muted-foreground/80" />,
        run: () => {
          const project = projects[focusedWs]
          if (project) {
            setOpen(false)
            useDialogStore.getState().showTextEdit({
              title: 'Rename project',
              defaultValue: project.name,
              confirmLabel: 'Rename',
            }).then((name) => {
              if (name && name !== project.name) {
                updateProject(project.id, name).catch(() => { })
              }
            })
          } else {
            setOpen(false)
          }
        },
      },
      {
        kind: "action",
        value: "rename-pane",
        searchTerms: ["rename pane", "change pane name", "rename focused pane"],
        title: "Rename pane",
        description: "Rename the focused pane",
        icon: <Pencil className="size-4 text-muted-foreground/80" />,
        run: () => {
          const state = useLayoutStore.getState()
          const project = state.projects[state.focusedWs]
          const pane = project ? getActivePanes(project).find(p => p.id === state.focusedPaneId) : undefined
          if (pane) {
            const currentName = resolvePaneTitle(pane)
            setOpen(false)
            useDialogStore.getState().showTextEdit({
              title: 'Rename pane',
              defaultValue: currentName,
              confirmLabel: 'Rename',
            }).then((name) => {
              if (name && name !== currentName) {
                updatePane(pane.id, { name }).catch(() => { })
              }
            })
          } else {
            setOpen(false)
          }
        },
      },
      {
        kind: "action",
        value: "rename-tab",
        searchTerms: ["rename tab", "change tab name", "rename current tab"],
        title: "Rename tab",
        description: "Rename the current tab",
        icon: <Pencil className="size-4 text-muted-foreground/80" />,
        run: () => {
          const state = useLayoutStore.getState()
          const project = state.projects[state.focusedWs]
          const tab = project?.tabs.find(t => t.id === (project.focusedTabId ?? project.tabs[0]?.id)) ?? project?.tabs[0]
          if (tab) {
            setOpen(false)
            useDialogStore.getState().showTextEdit({
              title: 'Rename tab',
              defaultValue: tab.name,
              confirmLabel: 'Rename',
            }).then((name) => {
              if (name && name !== tab.name) {
                updateTab(tab.id, name).catch(() => { })
              }
            })
          } else {
            setOpen(false)
          }
        },
      },
      {
        kind: "action",
        value: "delete-tab",
        searchTerms: ["delete tab", "remove tab", "close tab", "close current tab"],
        title: "Delete tab",
        description: "Delete the current tab and all its panes",
        icon: <Trash2 className="size-4 text-muted-foreground/80" />,
        run: () => {
          const state = useLayoutStore.getState()
          const project = state.projects[state.focusedWs]
          const tab = project?.tabs.find(t => t.id === (project.focusedTabId ?? project.tabs[0]?.id)) ?? project?.tabs[0]
          if (!tab) {
            setOpen(false)
            return
          }
          setOpen(false)
          useDialogStore.getState().showConfirm({
            title: 'Delete tab',
            message: `Delete tab "${tab.name}" and all its panes?`,
          }).then((confirmed) => {
            if (!confirmed) return
            if (project && project.tabs.length === 1 && !shouldSkipLastTabConfirm()) {
              useDialogStore.getState().showConfirm({
                title: 'Delete Project',
                message: `This will delete the project "${project.name}" and all its contents. Continue?`
              }).then((ok) => {
                if (ok) deleteTab.mutate(tab.id)
              })
            } else {
              deleteTab.mutate(tab.id)
            }
          })
        },
      },
      {
        kind: "action",
        value: "delete-project",
        searchTerms: ["delete project", "remove project", "close project"],
        title: "Delete project",
        description: "Delete the current project",
        icon: <Trash2 className="size-4 text-muted-foreground/80" />,
        run: () => {
          const project = projects[focusedWs]
          if (project) {
            setOpen(false)
            useDialogStore.getState().showConfirm({
              title: 'Delete project',
              message: `Delete project "${project.name}"? This cannot be undone.`,
            }).then((ok) => {
              if (ok) deleteProject(project.id).catch(() => { })
            })
          } else {
            setOpen(false)
          }
        },
      },
      // Pane commands
      ...paneActions,
      ...paneRightActions,
      ...paneSplitDownActions,
      ...registeredPanes.filter(p => p.launchSchema).map(p => ({
        kind: "action" as const,
        value: `new-${p.id}-with-params`,
        searchTerms: [`new ${p.title.toLowerCase()} with parameters`, `open ${p.title.toLowerCase()} with parameters`, `launch ${p.title.toLowerCase()}`, p.title.toLowerCase()],
        title: `New ${p.title} with parameters`,
        description: p.description ? `${p.description} — with saved parameters` : `Open a ${p.title.toLowerCase()} with saved launch parameters`,
        icon: <Play className="size-4 text-muted-foreground/80" />,
        run: () => {
          setOpen(false)
          onOpenLaunch(p.id)
        },
      })),
      {
        kind: "action",
        value: "split-down",
        searchTerms: ["split pane", "split down", "split terminal", "horizontal split"],
        title: "Split pane down",
        description: "Split focused pane horizontally",
        icon: <SquareSplitHorizontal className="size-4 text-muted-foreground/80" />,
        shortcut: bindingShortcut('layout:split-down'),
        run: () => {
          window.dispatchEvent(new CustomEvent('pane:split-down', { detail: {} }))
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "close-pane",
        searchTerms: ["close pane", "remove pane", "delete pane"],
        title: "Close pane",
        description: "Close the focused pane",
        icon: <X className="size-4 text-muted-foreground/80" />,
        shortcut: bindingShortcut('layout:close-pane'),
        run: () => {
          const state = useLayoutStore.getState()
          if (state.focusedPaneId) deletePane(state.focusedPaneId).catch(() => { })
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "close-column",
        searchTerms: ["close column", "remove column", "delete column", "close project tab"],
        title: "Delete column",
        description: "Delete the focused column and all its panes",
        icon: <ArrowUpFromLine className="size-4 text-muted-foreground/80" />,
        shortcut: bindingShortcut('layout:close-column'),
        run: () => {
          const state = useLayoutStore.getState()
          const project = state.projects[state.focusedWs]
          if (!project) return
          const pane = getActivePanes(project).find(p => p.id === state.focusedPaneId)
          if (!pane) return
          const colPanes = getActivePanes(project).filter(p => p.columnId === pane.columnId)
          for (const p of colPanes) {
            deletePane(p.id).catch(() => { })
          }
          setOpen(false)
        },
      },
      // Pane reorder commands
      {
        kind: "action",
        value: "move-pane-up",
        searchTerms: ["move pane up", "pane up", "reorder pane"],
        title: "Move pane up",
        description: "Move focused pane up in the tile",
        icon: <ArrowUp className="size-4 text-muted-foreground/80" />,
        shortcut: bindingShortcut('layout:move-pane-up'),
        run: () => {
          const state = useLayoutStore.getState()
          if (state.focusedPaneId) movePaneUp(state.focusedWs, state.focusedPaneId)
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "move-pane-down",
        searchTerms: ["move pane down", "pane down", "reorder pane"],
        title: "Move pane down",
        description: "Move focused pane down in the tile",
        icon: <ArrowDown className="size-4 text-muted-foreground/80" />,
        shortcut: bindingShortcut('layout:move-pane-down'),
        run: () => {
          const state = useLayoutStore.getState()
          if (state.focusedPaneId) movePaneDown(state.focusedWs, state.focusedPaneId)
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "move-pane-left",
        searchTerms: ["move pane left", "pane left", "reorder pane"],
        title: "Move pane left",
        description: "Move focused pane to the left tile",
        icon: <ArrowLeft className="size-4 text-muted-foreground/80" />,
        shortcut: bindingShortcut('layout:move-pane-left'),
        run: () => {
          const state = useLayoutStore.getState()
          if (state.focusedPaneId) movePaneLeft(state.focusedWs, state.focusedPaneId)
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "move-pane-right",
        searchTerms: ["move pane right", "pane right", "reorder pane"],
        title: "Move pane right",
        description: "Move focused pane to the right tile",
        icon: <ArrowRight className="size-4 text-muted-foreground/80" />,
        shortcut: bindingShortcut('layout:move-pane-right'),
        run: () => {
          const state = useLayoutStore.getState()
          if (state.focusedPaneId) movePaneRight(state.focusedWs, state.focusedPaneId)
          setOpen(false)
        },
      },
      ...moveToTabActions,
      {
        kind: "action",
        value: "toggle-sidebar",
        searchTerms: ["toggle sidebar", "sidebar", "panel", "toggle panel"],
        title: "Toggle sidebar",
        icon: <PanelRightClose className="size-4 text-muted-foreground/80" />,
        run: () => {
          toggleSidebar()
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "toggle-zen-mode",
        searchTerms: ["zen mode", "zen", "focus", "distraction free", "hide sidebar", "minimal"],
        title: "Toggle zen mode",
        description: "Hide sidebar, tab bar and status bar",
        icon: <Focus className="size-4 text-muted-foreground/80" />,
        shortcut: bindingShortcut('global:zen-mode'),
        run: () => {
          useZenModeStore.getState().toggleZen()
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "open-overview",
        searchTerms: ["overview", "mission control", "zoom out", "all projects", "niri"],
        title: "Open overview",
        description: "Zoomed-out view of all projects",
        icon: <LayoutGrid className="size-4 text-muted-foreground/80" />,
        shortcut: bindingShortcut('global:toggle-overview'),
        run: () => {
          toggleOverview()
          setOpen(false)
        },
      },
    ]

    result.push({ value: "actions", label: "Actions", items: actions })

    // ── Settings group ───────────────────────────────────────────────────
    const settingsItems: CommandItemData[] = [
      // ── Toggles ──────────────────────────────────────────────────────
      {
        kind: "action",
        value: "setting-toggle-pane-headers",
        searchTerms: ["pane headers", "show headers", "toggle headers", "header bar"],
        title: "Pane Headers",
        description: "Show header bar on each pane",
        icon: <RectangleHorizontal className="size-4 text-muted-foreground/80" />,
        badge: useSettingsStore.getState().showPaneHeaders ? 'On' : 'Off',
        run: () => {
          const s = useSettingsStore.getState()
          s.setShowPaneHeaders(!s.showPaneHeaders)
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "setting-toggle-tab-bar",
        searchTerms: ["tab bar", "tab bar mode", "floating tabs", "toggle tab bar"],
        title: "Tab Bar",
        description: `Tab bar display mode`,
        icon: <AlignLeft className="size-4 text-muted-foreground/80" />,
        badge: useSettingsStore.getState().tabBarMode === 'floating' ? 'Floating' : 'Normal',
        run: () => {
          useSettingsStore.getState().toggleTabBarMode()
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "setting-toggle-status-bar",
        searchTerms: ["status bar", "status bar mode", "floating status", "toggle status bar"],
        title: "Status Bar",
        description: `Status bar display mode`,
        icon: <GripHorizontal className="size-4 text-muted-foreground/80" />,
        badge: useSettingsStore.getState().statusBarMode === 'floating' ? 'Floating' : 'Normal',
        run: () => {
          useSettingsStore.getState().toggleStatusBarMode()
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "setting-toggle-layout-animations",
        searchTerms: ["layout animations", "animations", "disable animations", "toggle animations", "transition"],
        title: "Layout Animations",
        description: "Animate pane resize, split, and move transitions",
        icon: <LayoutGrid className="size-4 text-muted-foreground/80" />,
        badge: useSettingsStore.getState().layoutAnimations ? 'On' : 'Off',
        run: () => {
          const s = useSettingsStore.getState()
          s.setLayoutAnimations(!s.layoutAnimations)
          setOpen(false)
        },
      },
      // ── Theme Mode ───────────────────────────────────────────────────
      {
        kind: "action",
        value: "setting-theme-light",
        searchTerms: ["theme", "light", "light mode", "appearance"],
        title: "Theme: Light",
        description: "Switch to light appearance",
        icon: <Sun className="size-4 text-muted-foreground/80" />,
        badge: theme === 'light' ? 'Active' : undefined,
        run: () => { setTheme('light'); setOpen(false) },
      },
      {
        kind: "action",
        value: "setting-theme-dark",
        searchTerms: ["theme", "dark", "dark mode", "appearance"],
        title: "Theme: Dark",
        description: "Switch to dark appearance",
        icon: <Moon className="size-4 text-muted-foreground/80" />,
        badge: theme === 'dark' ? 'Active' : undefined,
        run: () => { setTheme('dark'); setOpen(false) },
      },
      // ── Theme Variant ────────────────────────────────────────────────
      ...themeVariants.map(v => ({
        kind: "action" as const,
        value: `setting-variant-${v.id}`,
        searchTerms: ["variant", "theme variant", "color scheme", v.name.toLowerCase()],
        title: `Theme: ${v.name}`,
        description: `Use the ${v.name} color preset`,
        icon: <Palette className="size-4 text-muted-foreground/80" />,
        badge: themeVariant === v.id ? 'Active' : undefined,
        run: () => { setThemeVariant(v.id); setOpen(false) },
      })),
      // ── Leader Hints ─────────────────────────────────────────────────
      {
        kind: "action",
        value: "setting-leader-disabled",
        searchTerms: ["leader hints", "leader disabled", "hints off", "keybinding hints"],
        title: "Leader Hints: Off",
        description: "Hide keybinding sequence hints",
        icon: <ToggleLeft className="size-4 text-muted-foreground/80" />,
        badge: useSettingsStore.getState().leaderHintMode === 'disabled' ? 'Active' : undefined,
        run: () => { useSettingsStore.getState().setLeaderHintMode('disabled'); setOpen(false) },
      },
      {
        kind: "action",
        value: "setting-leader-compact",
        searchTerms: ["leader hints", "leader compact", "hints compact", "keybinding hints"],
        title: "Leader Hints: Compact",
        description: "Show compact keybinding hints",
        icon: <Monitor className="size-4 text-muted-foreground/80" />,
        badge: useSettingsStore.getState().leaderHintMode === 'compact' ? 'Active' : undefined,
        run: () => { useSettingsStore.getState().setLeaderHintMode('compact'); setOpen(false) },
      },
      {
        kind: "action",
        value: "setting-leader-full",
        searchTerms: ["leader hints", "leader full", "hints full", "keybinding hints"],
        title: "Leader Hints: Full",
        description: "Show detailed keybinding hints",
        icon: <ToggleRight className="size-4 text-muted-foreground/80" />,
        badge: useSettingsStore.getState().leaderHintMode === 'full' ? 'Active' : undefined,
        run: () => { useSettingsStore.getState().setLeaderHintMode('full'); setOpen(false) },
      },
      // ── Border Size ──────────────────────────────────────────────────
      {
        kind: "action",
        value: "setting-border-none",
        searchTerms: ["border", "border size", "border none", "no border"],
        title: "Border Size: None",
        description: "No pane borders",
        icon: <SquareSplitHorizontal className="size-4 text-muted-foreground/80 opacity-50" />,
        badge: useSettingsStore.getState().borderSize === 0 ? 'Active' : undefined,
        run: () => { useSettingsStore.getState().setBorderSize(0); setOpen(false) },
      },
      {
        kind: "action",
        value: "setting-border-thin",
        searchTerms: ["border", "border size", "border thin", "thin border"],
        title: "Border Size: Thin",
        icon: <SquareSplitHorizontal className="size-4 text-muted-foreground/80" />,
        badge: useSettingsStore.getState().borderSize === 1 ? 'Active' : undefined,
        run: () => { useSettingsStore.getState().setBorderSize(1); setOpen(false) },
      },
      {
        kind: "action",
        value: "setting-border-normal",
        searchTerms: ["border", "border size", "border normal", "normal border"],
        title: "Border Size: Normal",
        icon: <SquareSplitHorizontal className="size-4 text-muted-foreground/80" />,
        badge: useSettingsStore.getState().borderSize === 2 ? 'Active' : undefined,
        run: () => { useSettingsStore.getState().setBorderSize(2); setOpen(false) },
      },
      {
        kind: "action",
        value: "setting-border-thick",
        searchTerms: ["border", "border size", "border thick", "thick border"],
        title: "Border Size: Thick",
        icon: <SquareSplitHorizontal className="size-4 text-muted-foreground/80" />,
        badge: useSettingsStore.getState().borderSize === 3 ? 'Active' : undefined,
        run: () => { useSettingsStore.getState().setBorderSize(3); setOpen(false) },
      },
    ]
    result.push({ value: "settings", label: "Settings", items: settingsItems })

    if (presetItems.length > 0) result.push({ value: 'launch-presets', label: 'Launch Presets', items: presetItems })
    if (actionItems.length > 0) result.push({ value: 'addon-actions', label: 'Addon Actions', items: actionItems })

    // ── Pane operations group (context-aware) ─────────────────────────────
    if (addonOperations.length > 0) {
      const addonItems: CommandItemData[] = addonOperations.flatMap(operation => {
        const makeItem = (): CommandItemData => ({
          kind: "action",
          value: `addon-operation:${operation.addonId}:${operation.pane}:${operation.name}`,
          searchTerms: [operation.name, operation.title ?? '', operation.description, operation.pane, operation.addonId, "addon", operation.kind],
          title: (operation.title || operation.name).replace(/_/g, ' '),
          description: operation.description || `${operation.addonId} / ${operation.pane}`,
          icon: <Zap className="size-4 text-muted-foreground/80" />,
          badge: operation.kind === 'mutation' ? 'Write' : 'Read',
          run: async () => {
            const state = useLayoutStore.getState()
            const w = state.projects[state.focusedWs]
            const activePane = w ? getActivePanes(w).find(p => p.id === state.focusedPaneId) : undefined
            if (activePane?.kind === operation.pane) {
              try {
                const runner = operation.kind === 'query' ? queryApi : mutationApi
                const result = await runner.run(operation.name, {
                  addon: operation.addonId,
                  pane: operation.pane,
                  paneId: activePane?.id,
                  params: '',
                })
                if (!result.success && result.error) {
                  showToast({ title: `${operation.title || operation.name} failed`, description: result.error.message, status: 'error' })
                }
              } catch (e) {
                showToast({ title: `${operation.title || operation.name} failed`, description: String(e), status: 'error' })
              }
            }
            setOpen(false)
          },
        })
        return [makeItem()]
      })
      result.push({ value: "addon-operations", label: "Pane Operations", items: addonItems })
    }

    // ── Project Tools group ────────────────────────────────────────────
    const wsTools: CommandItemData[] = [
      {
        kind: "action",
        value: "open-tasks",
        searchTerms: ["tasks", "run task", "task runner", "scripts"],
        title: "Run task...",
        description: "Open task runner",
        icon: <Play className="size-4 text-muted-foreground/80" />,
        run: () => {
          onOpenTools('tasks')
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "open-env",
        searchTerms: ["env", "environment variables", "env vars", "environment"],
        title: "Manage env vars",
        description: "Open environment variables manager",
        icon: <Terminal className="size-4 text-muted-foreground/80" />,
        run: () => {
          onOpenTools('env')
          setOpen(false)
        },
      },
    ]
    result.push({ value: "project-tools", label: "Project Tools", items: wsTools })

    if (serverPresets.length > 0) {
      result.push({
        value: 'server-presets',
        label: 'Workspace Presets',
        items: serverPresets.map(name => ({
          kind: 'action',
          value: `server-preset:${name}`,
          searchTerms: [name, 'workspace preset', 'preset', 'load'],
          title: name,
          description: 'Create a workspace from this server preset',
          icon: <Database className="size-4 text-muted-foreground/80" />,
          badge: 'Server',
          run: () => {
            presetApi.load(name).then(() => showToast({ title: 'Preset loaded', description: `Created workspace from ${name}`, status: 'success' })).catch(error => showToast({ title: 'Could not load preset', description: String(error), status: 'error' }))
            setOpen(false)
          },
        })),
      })
    }

    // ── Navigation group ─────────────────────────────────────────────────
    const nav: CommandItemData[] = [
      {
        kind: "action",
        value: "settings-general",
        searchTerms: ["settings", "preferences", "general", "configuration"],
        title: "Settings",
        description: "General settings",
        icon: <Settings className="size-4 text-muted-foreground/80" />,
        shortcut: bindingShortcut('global:settings'),
        run: () => {
          setOpen(false)
          setSettingsOpen(true)
          setSettingsTab("general")
        },
      },
      {
        kind: "action",
        value: "settings-keybindings",
        searchTerms: ["keybindings", "shortcuts", "keys", "hotkeys"],
        title: "Keybindings settings",
        icon: <Keyboard className="size-4 text-muted-foreground/80" />,
        run: () => {
          setOpen(false)
          setSettingsOpen(true)
          setSettingsTab("keybindings")
        },
      },
      {
        kind: "action",
        value: "welcome-tour",
        searchTerms: ["welcome", "onboarding", "tour", "intro", "setup", "getting started"],
        title: "Welcome tour",
        description: "Extension, shortcuts and notifications",
        icon: <Sparkles className="size-4 text-muted-foreground/80" />,
        run: () => {
          setOpen(false)
          window.dispatchEvent(new CustomEvent('show-onboarding'))
        },
      },
      {
        kind: "action",
        value: "settings-about",
        searchTerms: ["about", "info", "version"],
        title: "About",
        icon: <Info className="size-4 text-muted-foreground/80" />,
        run: () => {
          setOpen(false)
          setSettingsOpen(true)
          setSettingsTab("about")
        },
      },
      {
        kind: "action",
        value: "project-settings",
        searchTerms: ["project settings", "project config", "project configuration"],
        title: "Project Settings",
        description: "Configure current project",
        icon: <Settings className="size-4 text-muted-foreground/80" />,
        run: () => {
          const state = useLayoutStore.getState()
          const project = state.projects[state.focusedWs]
          if (project) {
            onOpenWsSettings(project.id, project.name)
          }
          setOpen(false)
        },
      },
      ...(isAdmin ? [{
        kind: "action" as const,
        value: "admin-settings",
        searchTerms: ["admin settings", "admin", "server settings", "server admin", "server configuration"],
        title: "Admin Settings",
        description: "Server administration: users, add-ons, workspaces, presets",
        icon: <Settings className="size-4 text-muted-foreground/80" />,
        run: () => {
          onOpenAdmin()
        },
      }] : []),
    ]

    result.push({ value: "navigation", label: "Navigation", items: nav })

    // ── Projects group ────────────────────────────────────────────────
    if (projects.length > 0) {
      const wsItems: CommandItemData[] = projects.map((project, i) => ({
        kind: "action",
        value: `project:${project.id}`,
        searchTerms: [project.name, `project ${i + 1}`, `project ${i + 1}`],
        title: project.name,
        description: `${getActiveColumns(project).length} column${getActiveColumns(project).length !== 1 ? "s" : ""}`,
        icon: <FolderKanban className="size-4 text-muted-foreground/80" />,
        run: () => {
          selectProject(i)
          setOpen(false)
        },
      }))
      result.push({ value: "projects", label: "Projects", items: wsItems })
    }

    // ── Panes in current project ──────────────────────────────────────
    const currentWs = projects[focusedWs]
    if (currentWs) {
      const paneItems: CommandItemData[] = getActivePanes(currentWs).map((pane) => {
        const Icon = paneRegistry.getIcon(pane.kind) ?? FolderTree
        const isFocused = pane.id === focusedPaneId
        const colIdx = getActiveColumns(currentWs).findIndex(c => c.id === pane.columnId) + 1
        const paneTitle = resolvePaneTitle(pane)
        const extraTerms = extractPaneExtraSearchTerms(pane.extra)
        return {
          kind: "action",
          value: `pane:${pane.id}`,
          searchTerms: [
            paneTitle,
            pane.kind,
            `pane ${pane.id}`,
            currentWs.name,
            ...extraTerms,
            ...(isFocused ? ["focused", "active"] : []),
          ],
          title: (
            <span className="flex items-center gap-2">
              <span>{paneTitle}</span>
              <span className="text-muted-foreground/50 text-[10px] tabular-nums font-mono">#{pane.id}</span>
              {isFocused && (
                <span className="text-[10px] bg-accent text-accent-foreground px-1 rounded">active</span>
              )}
            </span>
          ),
          description: `${currentWs.name} / Column ${colIdx}`,
          icon: <Icon className="size-4 text-muted-foreground/80" />,
          run: () => {
            focusPaneById(pane.id)
            setOpen(false)
          },
        }
      })
      if (paneItems.length > 0) {
        result.push({ value: "panes", label: "Panes", items: paneItems })
      }
    }

    return result
  }, [
    projects,
    focusedWs,
    focusedPaneId,
    addonOperations,
    focusPaneById,
    selectProject,
    toggleOverview,
    toggleSidebar,
    launchPresets,
    addonActions,
    serverPresets,
    workspaceId,
    showToast,
    onOpenTools,
    onOpenWsSettings,
    onOpenAdmin,
    onOpenLaunch,
    setOpen,
    setSettingsOpen,
    setSettingsTab,
    theme,
    setTheme,
    themeVariant,
    setThemeVariant,
    bindings,
    keybindingEngine,
    deleteTab,
    isAdmin,
    registeredPanes,
  ])

  // ── Filter ────────────────────────────────────────────────────────────────

  const filtered = useMemo(() => filterGroups(groups, deferredQuery), [groups, deferredQuery])
  const isActionsOnly = deferredQuery.trimStart().startsWith(">")

  // ── Execute item ──────────────────────────────────────────────────────────

  const handleExecute = useCallback((item: CommandItemData) => {
    item.run()
  }, [])

  // ── Handle key down (Backspace to go back is not needed here) ─────────────

  const handleKeyDown = useCallback((e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      clearNavigationRequest()
      setOpen(false)
    }
  }, [setOpen, clearNavigationRequest])

  return (
    <CommandDialogPopup
      aria-label="Command palette"
      className="overflow-hidden p-0"
      data-testid="command-palette"
      finalFocus={false}
      onBackdropPointerDown={() => setOpen(false)}
    >
      <Command
        aria-label="Command palette"
        autoHighlight="always"
        mode="none"
        onValueChange={setQuery}
        value={query}
      >
        <CommandInput
          ref={inputRef}
          placeholder={
            isActionsOnly
              ? "Search actions..."
              : "Search commands, projects, and panes..."
          }
          onKeyDown={handleKeyDown}
        />
        <CommandPanel className="p-0">
          <CommandList className="p-0">
            {filtered.length === 0 ? (
              <CommandEmpty>
                <span className="py-10 text-center text-sm text-muted-foreground block">
                  {isActionsOnly
                    ? "No matching actions."
                    : "No matching commands, projects, or panes."}
                </span>
              </CommandEmpty>
            ) : (
              filtered.map((group) => (
                <CommandGroup items={group.items} key={group.value}>
                  <CommandGroupLabel>{group.label}</CommandGroupLabel>
                  <CommandCollection>
                    {(item: CommandItemData) => (
                      <CommandItem
                        value={item.value}
                        key={item.value}
                        className="cursor-pointer gap-2"
                        onMouseDown={(e: React.MouseEvent) => e.preventDefault()}
                        onClick={() => handleExecute(item)}
                      >
                        {item.icon}
                        {item.description ? (
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="flex min-w-0 items-center gap-1.5 text-sm text-foreground">
                              <span className="truncate">{item.title}</span>
                            </span>
                            <span className="truncate text-muted-foreground/70 text-xs">
                              {item.description}
                            </span>
                          </span>
                        ) : (
                          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-foreground">
                            <span className="truncate">{item.title}</span>
                          </span>
                        )}
                        {item.badge && <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{item.badge}</span>}
                        {item.shortcut && <CommandShortcut>{item.shortcut}</CommandShortcut>}
                      </CommandItem>
                    )}
                  </CommandCollection>
                </CommandGroup>
              ))
            )}
          </CommandList>
          <div className="flex items-center justify-between border-t border-border px-3 py-2 text-[10px] text-muted-foreground">
            <span><kbd className="rounded bg-muted px-1">↑</kbd> <kbd className="rounded bg-muted px-1">↓</kbd> navigate · <kbd className="rounded bg-muted px-1">Enter</kbd> run</span>
            <span><kbd className="rounded bg-muted px-1">Ctrl N</kbd>/<kbd className="rounded bg-muted px-1">Ctrl P</kbd> next/previous · <kbd className="rounded bg-muted px-1">Esc</kbd> close</span>
          </div>
        </CommandPanel>
      </Command>
    </CommandDialogPopup>
  )
}

// ─── CommandPanel inline (not exported from ui/command at the right signature) ──

function CommandPanel({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        " not-has-[+[data-slot=command-footer]]:-mb-px relative min-h-0 overflow-hidden rounded-t-xl not-has-[+[data-slot=command-footer]]:rounded-b-2xl border border-b-0 bg-popover bg-clip-padding shadow-xs/5 [clip-path:inset(0_1px)] not-has-[+[data-slot=command-footer]]:[clip-path:inset(0_1px_1px_1px_round_0_0_calc(var(--radius-2xl)-1px)_calc(var(--radius-2xl)-1px))] before:pointer-events-none before:absolute before:inset-0 before:rounded-t-[calc(var(--radius-xl)-1px)] **:data-[slot=scroll-area-scrollbar]:mt-2 [touch-action:pan-y] border-border bg-secondary",
        className,
      )}
      {...props}
    />
  )
}
