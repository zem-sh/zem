import { useEffect, useMemo, useState, useCallback, useDeferredValue, type KeyboardEvent, type ReactNode } from "react"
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
import { useLayoutStore, getActiveColumns, getActivePanes } from "@/store/layout-store"
import { paneRegistry } from "@zem/pane"
import { useSidebar } from "@/components/ui/sidebar"
import { useSettingsStore } from "@/store/settings-store"
import { addonCache } from "@/store/addon-cache"
import { commandApi } from "@/lib/api"
import { createWorkspace, updateWorkspace, deleteWorkspace, createPane, deletePane } from "@/lib/queries"
import { WorkspaceToolsDialog } from "@/components/dialog"
import { WorkspaceSettingsDialog } from "@/components/dialog"
import {
  ArrowUpFromLine,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  FolderKanban,
  Settings,
  Keyboard,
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
} from "lucide-react"
import { cn } from "@/lib/utils"

// ─── Types ────────────────────────────────────────────────────────────────────

interface CommandItemData {
  kind: "action" | "submenu"
  value: string
  searchTerms: string[]
  title: ReactNode
  description?: string
  icon: ReactNode
  shortcut?: string
  run: () => void
}

interface CommandGroupData {
  value: string
  label: string
  items: CommandItemData[]
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const normalizeSearch = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ")

function filterGroups(groups: CommandGroupData[], query: string): CommandGroupData[] {
  const normalized = normalizeSearch(query)
  if (!normalized) return groups

  return groups
    .map((g) => ({
      ...g,
      items: g.items.filter((item) =>
        item.searchTerms.some((t) => normalizeSearch(t).includes(normalized)),
      ),
    }))
    .filter((g) => g.items.length > 0)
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
        />
      </CommandDialog>
      <WorkspaceToolsDialog open={toolsOpen} onOpenChange={setToolsOpen} tab={toolsTab} />
      <WorkspaceSettingsDialog
        open={wsSettingsOpen}
        onOpenChange={setWsSettingsOpen}
        workspaceId={wsSettingsData.wsId}
        workspaceName={wsSettingsData.wsName}
      />
    </>
  )
}

function CommandPaletteDialog({
  onOpenTools,
  onOpenWsSettings,
}: {
  onOpenTools: (tab: 'tasks' | 'env') => void
  onOpenWsSettings: (wsId: number, wsName: string) => void
}) {
  const open = useCommandPaletteStore((s) => s.open)
  const setOpen = useCommandPaletteStore((s) => s.setOpen)

  useEffect(() => {
    return () => {
      setOpen(false)
    }
  }, [setOpen])

  if (!open) return null

  return <CommandPaletteContent onOpenTools={onOpenTools} onOpenWsSettings={onOpenWsSettings} />
}

function CommandPaletteContent({
  onOpenTools,
  onOpenWsSettings,
}: {
  onOpenTools: (tab: 'tasks' | 'env') => void
  onOpenWsSettings: (wsId: number, wsName: string) => void
}) {
  const setOpen = useCommandPaletteStore((s) => s.setOpen)
  const [query, setQuery] = useState("")
  const deferredQuery = useDeferredValue(query)
  const { toggleSidebar } = useSidebar()
  const setSettingsOpen = useSettingsStore((s) => s.setSettingsOpen)
  const setSettingsTab = useSettingsStore((s) => s.setSettingsTab)
  const [addonCommands, setAddonCommands] = useState<Array<{ name: string; description: string; pane: string | null; addonId: string }>>([])

  const {
    workspaces,
    focusedWs,
    focusedPaneId,
    focusPaneById,
    selectWorkspace,
    toggleOverview,
    movePaneUp,
    movePaneDown,
    movePaneLeft,
    movePaneRight,
  } = useLayoutStore()

  // Load addon commands for active pane
  useEffect(() => {
    if (!focusedPaneId) return
    const currentWs = workspaces[focusedWs]
    if (!currentWs) return

    const activePane = getActivePanes(currentWs).find(p => p.id === focusedPaneId)
    if (!activePane) return

    addonCache.getCommandsForPane(activePane.id, activePane.kind).then(cmds => {
      setAddonCommands(cmds)
    }).catch(() => setAddonCommands([]))
  }, [focusedPaneId, focusedWs, workspaces])

  // ── Build groups ──────────────────────────────────────────────────────────

  const groups = useMemo<CommandGroupData[]>(() => {
    const result: CommandGroupData[] = []

    // ── Actions group ────────────────────────────────────────────────────
    const paneActions: CommandItemData[] = paneRegistry.getAll().map(p => ({
      kind: "action",
      value: `new-${p.kind}-tile`,
      searchTerms: [`new ${p.title.toLowerCase()} tile`, p.title.toLowerCase(), `add ${p.title.toLowerCase()}`],
      title: `New ${p.title} tile`,
      description: `Add a ${p.title.toLowerCase()} tile`,
      icon: <p.icon className="size-4 text-muted-foreground/80" />,
      run: () => {
        const state = useLayoutStore.getState()
        const ws = state.workspaces[state.focusedWs]
        if (!ws) return
        const colCount = getActiveColumns(ws).length
        const newColId = Math.random().toString(36).slice(2, 10)
        const tabId = ws.focusedTabId ?? ws.tabs[0]?.id
        if (!tabId) return
        createPane({
          tab_id: tabId,
          kind: p.kind,
          name: "",
          width: 0.5,
          height: 1,
          position: colCount,
          column_idx: colCount,
          row_idx: 0,
        }).then(created => {
          useLayoutStore.getState().focusNewPane(ws.id, newColId, 0, created.id)
        }).catch(() => { })
        setOpen(false)
      },
    }))

    const actions: CommandItemData[] = [
      // Workspace commands
      {
        kind: "action",
        value: "new-workspace",
        searchTerms: ["new workspace", "create workspace", "add workspace"],
        title: "New workspace",
        description: "Create a new workspace",
        icon: <Plus className="size-4 text-muted-foreground/80" />,
        run: () => {
          createWorkspace(`untitled ${workspaces.length + 1}`).catch(() => { })
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "rename-workspace",
        searchTerms: ["rename workspace", "change workspace name"],
        title: "Rename workspace",
        description: "Rename the current workspace",
        icon: <Pencil className="size-4 text-muted-foreground/80" />,
        run: () => {
          const ws = workspaces[focusedWs]
          if (ws) {
            const name = prompt("New workspace name:", ws.name)
            if (name && name !== ws.name) {
              updateWorkspace(ws.id, name).catch(() => { })
            }
          }
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "delete-workspace",
        searchTerms: ["delete workspace", "remove workspace", "close workspace"],
        title: "Delete workspace",
        description: "Delete the current workspace",
        icon: <Trash2 className="size-4 text-muted-foreground/80" />,
        run: () => {
          const ws = workspaces[focusedWs]
          if (ws && confirm(`Delete workspace "${ws.name}"?`)) {
            deleteWorkspace(ws.id).catch(() => { })
          }
          setOpen(false)
        },
      },
      // Pane commands
      ...paneActions,
      {
        kind: "action",
        value: "split-down",
        searchTerms: ["split pane", "split down", "split terminal", "horizontal split"],
        title: "Split pane down",
        description: "Split focused pane horizontally",
        icon: <SquareSplitHorizontal className="size-4 text-muted-foreground/80" />,
        shortcut: "⌘S",
        run: () => {
          const state = useLayoutStore.getState()
          const ws = state.workspaces[state.focusedWs]
          if (!ws) return
          const pane = getActivePanes(ws).find(p => p.id === state.focusedPaneId)
          if (!pane) return
          const colPanes = getActivePanes(ws).filter(p => p.columnId === pane.columnId)
          const colIdx = getActiveColumns(ws).findIndex(c => c.id === pane.columnId)
          const tabId = ws.focusedTabId ?? ws.tabs[0]?.id
          if (!tabId) return
          createPane({
            tab_id: tabId,
            kind: pane.kind,
            name: "",
            width: 1,
            height: 1,
            position: colPanes.length,
            column_idx: colIdx,
            row_idx: colPanes.length,
          }).then(created => {
            useLayoutStore.getState().focusNewPane(ws.id, pane.columnId, colPanes.length, created.id)
          }).catch(() => { })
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
        shortcut: "⌘W",
        run: () => {
          const state = useLayoutStore.getState()
          if (state.focusedPaneId) deletePane(state.focusedPaneId).catch(() => { })
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "close-tile",
        searchTerms: ["close tile", "remove tile", "delete tile", "close workspace tab"],
        title: "Close tile",
        description: "Close the focused tile and all its panes",
        icon: <ArrowUpFromLine className="size-4 text-muted-foreground/80" />,
        shortcut: "⌘⇧C",
        run: () => {
          const state = useLayoutStore.getState()
          const ws = state.workspaces[state.focusedWs]
          if (!ws) return
          const pane = getActivePanes(ws).find(p => p.id === state.focusedPaneId)
          if (!pane) return
          const colPanes = getActivePanes(ws).filter(p => p.columnId === pane.columnId)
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
        shortcut: "⇧K",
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
        shortcut: "⇧J",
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
        shortcut: "⇧H",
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
        shortcut: "⇧L",
        run: () => {
          const state = useLayoutStore.getState()
          if (state.focusedPaneId) movePaneRight(state.focusedWs, state.focusedPaneId)
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "toggle-sidebar",
        searchTerms: ["toggle sidebar", "sidebar", "panel", "toggle panel"],
        title: "Toggle sidebar",
        icon: <PanelRightClose className="size-4 text-muted-foreground/80" />,
        shortcut: "⌘B",
        run: () => {
          toggleSidebar()
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "open-overview",
        searchTerms: ["overview", "mission control", "zoom out", "all workspaces", "niri"],
        title: "Open overview",
        description: "Zoomed-out view of all workspaces",
        icon: <LayoutGrid className="size-4 text-muted-foreground/80" />,
        shortcut: "⌘O",
        run: () => {
          toggleOverview()
          setOpen(false)
        },
      },
    ]

    result.push({ value: "actions", label: "Actions", items: actions })

    // ── Addon Commands group (context-aware) ─────────────────────────────
    if (addonCommands.length > 0) {
      const addonItems: CommandItemData[] = addonCommands.map(cmd => ({
        kind: "action",
        value: `addon:${cmd.name}`,
        searchTerms: [cmd.name, cmd.description, cmd.pane ?? "", "addon", "command"],
        title: cmd.name.replace(/_/g, ' '),
        description: cmd.description,
        icon: <Zap className="size-4 text-muted-foreground/80" />,
        run: async () => {
          const state = useLayoutStore.getState()
          const w = state.workspaces[state.focusedWs]
          const activePane = w ? getActivePanes(w).find(p => p.id === state.focusedPaneId) : undefined
          if (activePane) {
            try {
              await commandApi.run(cmd.name, { addon: cmd.addonId, pane: cmd.pane ?? undefined })
            } catch (e) {
              console.error(`Addon command ${cmd.name} failed:`, e)
            }
          }
          setOpen(false)
        },
      }))
      result.push({ value: "addon-commands", label: "Addon Commands", items: addonItems })
    }

    // ── Workspace Tools group ────────────────────────────────────────────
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
    result.push({ value: "workspace-tools", label: "Workspace Tools", items: wsTools })

    // ── Navigation group ─────────────────────────────────────────────────
    const nav: CommandItemData[] = [
      {
        kind: "action",
        value: "settings-general",
        searchTerms: ["settings", "preferences", "general", "configuration"],
        title: "Settings",
        description: "General settings",
        icon: <Settings className="size-4 text-muted-foreground/80" />,
        shortcut: "⌘,",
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
        value: "workspace-settings",
        searchTerms: ["workspace settings", "workspace config", "workspace configuration"],
        title: "Workspace Settings",
        description: "Configure current workspace",
        icon: <Settings className="size-4 text-muted-foreground/80" />,
        run: () => {
          const state = useLayoutStore.getState()
          const ws = state.workspaces[state.focusedWs]
          if (ws) {
            onOpenWsSettings(ws.id, ws.name)
          }
          setOpen(false)
        },
      },
    ]

    result.push({ value: "navigation", label: "Navigation", items: nav })

    // ── Workspaces group ────────────────────────────────────────────────
    if (workspaces.length > 0) {
      const wsItems: CommandItemData[] = workspaces.map((ws, i) => ({
        kind: "action",
        value: `workspace:${ws.id}`,
        searchTerms: [ws.name, `workspace ${i + 1}`, `ws ${i + 1}`],
        title: ws.name,
        description: `${getActiveColumns(ws).length} column${getActiveColumns(ws).length !== 1 ? "s" : ""}`,
        icon: <FolderKanban className="size-4 text-muted-foreground/80" />,
        run: () => {
          selectWorkspace(i)
          setOpen(false)
        },
      }))
      result.push({ value: "workspaces", label: "Workspaces", items: wsItems })
    }

    // ── Panes in current workspace ──────────────────────────────────────
    const currentWs = workspaces[focusedWs]
    if (currentWs) {
      const paneItems: CommandItemData[] = getActivePanes(currentWs).map((pane) => {
        const Icon = paneRegistry.getIcon(pane.kind) ?? FolderTree
        const isFocused = pane.id === focusedPaneId
        const colIdx = getActiveColumns(currentWs).findIndex(c => c.id === pane.columnId) + 1
        return {
          kind: "action",
          value: `pane:${pane.id}`,
          searchTerms: [
            pane.title,
            pane.kind,
            `pane ${pane.id}`,
            currentWs.name,
            ...(isFocused ? ["focused", "active"] : []),
          ],
          title: (
            <span className="flex items-center gap-2">
              <span>{pane.title}</span>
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
    workspaces,
    focusedWs,
    focusedPaneId,
    addonCommands,
    focusPaneById,
    selectWorkspace,
    toggleOverview,
    toggleSidebar,
    onOpenTools,
    onOpenWsSettings,
    setOpen,
    setSettingsOpen,
    setSettingsTab,
  ])

  // ── Filter ────────────────────────────────────────────────────────────────

  const filtered = useMemo(() => filterGroups(groups, deferredQuery), [groups, deferredQuery])
  const isActionsOnly = deferredQuery.startsWith(">")

  // ── Execute item ──────────────────────────────────────────────────────────

  const handleExecute = useCallback((item: CommandItemData) => {
    item.run()
  }, [])

  // ── Handle key down (Backspace to go back is not needed here) ─────────────

  const handleKeyDown = useCallback((e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setOpen(false)
    }
  }, [setOpen])

  return (
    <CommandDialogPopup
      aria-label="Command palette"
      className="overflow-hidden p-0"
      data-testid="command-palette"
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
          placeholder={
            isActionsOnly
              ? "Search actions..."
              : "Search commands, workspaces, and panes..."
          }
          onKeyDown={handleKeyDown}
        />
        <CommandPanel>
          <CommandList>
            {filtered.length === 0 ? (
              <CommandEmpty>
                <span className="py-10 text-center text-sm text-muted-foreground block">
                  {isActionsOnly
                    ? "No matching actions."
                    : "No matching commands, workspaces, or panes."}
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
                        {item.shortcut && <CommandShortcut>{item.shortcut}</CommandShortcut>}
                      </CommandItem>
                    )}
                  </CommandCollection>
                </CommandGroup>
              ))
            )}
          </CommandList>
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
        "-mx-px not-has-[+[data-slot=command-footer]]:-mb-px relative min-h-0 overflow-hidden rounded-t-xl not-has-[+[data-slot=command-footer]]:rounded-b-2xl border border-b-0 bg-popover bg-clip-padding shadow-xs/5 [clip-path:inset(0_1px)] not-has-[+[data-slot=command-footer]]:[clip-path:inset(0_1px_1px_1px_round_0_0_calc(var(--radius-2xl)-1px)_calc(var(--radius-2xl)-1px))] before:pointer-events-none before:absolute before:inset-0 before:rounded-t-[calc(var(--radius-xl)-1px)] **:data-[slot=scroll-area-scrollbar]:mt-2 [touch-action:pan-y] border-border bg-playground",
        className,
      )}
      {...props}
    />
  )
}
