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
import { useTilingStore } from "@/store/tiling-store"
import { paneRegistry } from "@maal/pane"
import { useSidebar } from "@/components/ui/sidebar"
import { useSettingsStore } from "@/store/settings-store"
import { addonCache } from "@/store/addon-cache"
import { addonApi } from "@/lib/api"
import { createWorkspace, updateWorkspace, deleteWorkspace, createPane, deletePane } from "@/lib/queries"
import { WorkspaceToolsDialog } from "@/components/workspace-tools-dialog"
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
  Package,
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
  const [toolsTab, setToolsTab] = useState<'tasks' | 'env' | 'tools'>('tasks')

  // Cmd+P is now handled by the root handler via the centralized shortcuts registry

  return (
    <>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandPaletteDialog onOpenTools={(tab) => { setToolsTab(tab); setToolsOpen(true) }} />
      </CommandDialog>
      <WorkspaceToolsDialog open={toolsOpen} onOpenChange={setToolsOpen} tab={toolsTab} />
    </>
  )
}

function CommandPaletteDialog({ onOpenTools }: { onOpenTools: (tab: 'tasks' | 'env' | 'tools') => void }) {
  const open = useCommandPaletteStore((s) => s.open)
  const setOpen = useCommandPaletteStore((s) => s.setOpen)

  useEffect(() => {
    return () => {
      setOpen(false)
    }
  }, [setOpen])

  if (!open) return null

  return <CommandPaletteContent onOpenTools={onOpenTools} />
}

function CommandPaletteContent({ onOpenTools }: { onOpenTools: (tab: 'tasks' | 'env' | 'tools') => void }) {
  const setOpen = useCommandPaletteStore((s) => s.setOpen)
  const [query, setQuery] = useState("")
  const deferredQuery = useDeferredValue(query)
  const { toggleSidebar } = useSidebar()
  const setSettingsOpen = useSettingsStore((s) => s.setOpen)
  const setSettingsTab = useSettingsStore((s) => s.setTab)
  const [addonCommands, setAddonCommands] = useState<Array<{ name: string; description: string; addon_name: string }>>([])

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
  } = useTilingStore()

  // Load addon commands for active pane
  useEffect(() => {
    if (!focusedPaneId) return
    const currentWs = workspaces[focusedWs]
    if (!currentWs) return

    const activePane = currentWs.tiles.flatMap(t => t.panes).find(p => p.id === focusedPaneId)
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
        const state = useTilingStore.getState()
        const ws = state.workspaces[state.focusedWs]
        if (!ws) return
        const tileCount = ws.tiles.length
        createPane({
          workspace_id: ws.id,
          kind: p.kind,
          name: "",
          width: 0.5,
          height: 1,
          position: tileCount,
          tile_index: tileCount,
          pane_index: 0,
        }).then(created => {
          useTilingStore.getState().focusNewPane(ws.id, tileCount, 0, created.id)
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
          const state = useTilingStore.getState()
          const ws = state.workspaces[state.focusedWs]
          const tileIdx = ws?.focusedTile ?? 0
          const tile = ws?.tiles[tileIdx]
          if (!ws || !tile) return
          const kind = tile.panes[tile.focusedPane]?.kind ?? 'terminal'
          const paneCount = tile.panes.length
          createPane({
            workspace_id: ws.id,
            kind,
            name: "",
            width: 1,
            height: 1,
            position: paneCount,
            tile_index: tileIdx,
            pane_index: paneCount,
          }).then(created => {
            useTilingStore.getState().focusNewPane(ws.id, tileIdx, paneCount, created.id)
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
          const state = useTilingStore.getState()
          const w = state.workspaces[state.focusedWs]
          const pane = w?.tiles[w.focusedTile]?.panes[w.tiles[w.focusedTile]?.focusedPane ?? 0]
          if (pane) deletePane(pane.id).catch(() => { })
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
          const state = useTilingStore.getState()
          const ws = state.workspaces[state.focusedWs]
          const tile = ws?.tiles[ws?.focusedTile ?? 0]
          if (tile) {
            for (const pane of tile.panes) {
              deletePane(pane.id).catch(() => { })
            }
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
          const state = useTilingStore.getState()
          const w = state.workspaces[state.focusedWs]
          if (w) {
            const tile = w.tiles[w.focusedTile]
            if (tile) movePaneUp(state.focusedWs, w.focusedTile, tile.focusedPane)
          }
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
          const state = useTilingStore.getState()
          const w = state.workspaces[state.focusedWs]
          if (w) {
            const tile = w.tiles[w.focusedTile]
            if (tile) movePaneDown(state.focusedWs, w.focusedTile, tile.focusedPane)
          }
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
          const state = useTilingStore.getState()
          const w = state.workspaces[state.focusedWs]
          if (w) {
            const tile = w.tiles[w.focusedTile]
            if (tile) movePaneLeft(state.focusedWs, w.focusedTile, tile.focusedPane)
          }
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
          const state = useTilingStore.getState()
          const w = state.workspaces[state.focusedWs]
          if (w) {
            const tile = w.tiles[w.focusedTile]
            if (tile) movePaneRight(state.focusedWs, w.focusedTile, tile.focusedPane)
          }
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
        searchTerms: [cmd.name, cmd.description, cmd.addon_name, "addon", "command"],
        title: cmd.name.replace(/_/g, ' '),
        description: cmd.description,
        icon: <Zap className="size-4 text-muted-foreground/80" />,
        run: async () => {
          const state = useTilingStore.getState()
          const w = state.workspaces[state.focusedWs]
          const activePane = w?.tiles.flatMap(t => t.panes).find(p => p.id === state.focusedPaneId)
          if (activePane) {
            try {
              await addonApi.runPaneCommand(activePane.id, cmd.name)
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
      {
        kind: "action",
        value: "open-devtools",
        searchTerms: ["dev tools", "development tools", "packages", "install"],
        title: "Dev tools",
        description: "Open development tools manager",
        icon: <Package className="size-4 text-muted-foreground/80" />,
        run: () => {
          onOpenTools('tools')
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
    ]

    result.push({ value: "navigation", label: "Navigation", items: nav })

    // ── Workspaces group ────────────────────────────────────────────────
    if (workspaces.length > 0) {
      const wsItems: CommandItemData[] = workspaces.map((ws, i) => ({
        kind: "action",
        value: `workspace:${ws.id}`,
        searchTerms: [ws.name, `workspace ${i + 1}`, `ws ${i + 1}`],
        title: ws.name,
        description: `${ws.tiles.length} tile${ws.tiles.length !== 1 ? "s" : ""}`,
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
      const paneItems: CommandItemData[] = currentWs.tiles.flatMap((tile, ti) =>
        tile.panes.map((pane) => {
          const Icon = paneRegistry.getIcon(pane.kind) ?? FolderTree
          const isFocused = pane.id === focusedPaneId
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
            description: `${currentWs.name} / Tile ${ti + 1}`,
            icon: <Icon className="size-4 text-muted-foreground/80" />,
            run: () => {
              focusPaneById(pane.id)
              setOpen(false)
            },
          }
        }),
      )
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
    movePaneUp,
    movePaneDown,
    movePaneLeft,
    movePaneRight,
    onOpenTools,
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
