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
import {
  ArrowUpFromLine,
  FolderKanban,
  LayoutPanelTop,
  Settings,
  Keyboard,
  Info,
  SquareSplitHorizontal,
  PanelRightClose,
  Plus,
  X,
  FolderTree,
  LayoutGrid,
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
  const toggleOpen = useCommandPaletteStore((s) => s.toggleOpen)

  // Listen for Cmd+P
  useEffect(() => {
    const handler = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented) return
      if ((e.metaKey || e.ctrlKey) && e.key === "p") {
        e.preventDefault()
        e.stopPropagation()
        toggleOpen()
      }
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [toggleOpen])

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandPaletteDialog />
    </CommandDialog>
  )
}

function CommandPaletteDialog() {
  const open = useCommandPaletteStore((s) => s.open)
  const setOpen = useCommandPaletteStore((s) => s.setOpen)

  useEffect(() => {
    return () => {
      setOpen(false)
    }
  }, [setOpen])

  if (!open) return null

  return <CommandPaletteContent />
}

function CommandPaletteContent() {
  const setOpen = useCommandPaletteStore((s) => s.setOpen)
  const [query, setQuery] = useState("")
  const deferredQuery = useDeferredValue(query)
  const { toggleSidebar } = useSidebar()
  const setSettingsOpen = useSettingsStore((s) => s.setOpen)
  const setSettingsTab = useSettingsStore((s) => s.setTab)

  const {
    workspaces,
    focusedWs,
    focusedPaneUuid,
    newWorkspace,
    newTile,
    splitDown,
    closePane,
    closeTile,
    focusPaneByUuid,
    selectWorkspace,
    toggleOverview,
  } = useTilingStore()

  // ── Build groups ──────────────────────────────────────────────────────────

  const groups = useMemo<CommandGroupData[]>(() => {
    const result: CommandGroupData[] = []

    // ── Actions group ────────────────────────────────────────────────────
    const actions: CommandItemData[] = [
      {
        kind: "action",
        value: "new-workspace",
        searchTerms: ["new workspace", "create workspace", "add workspace"],
        title: "New workspace",
        description: "Create a new workspace",
        icon: <Plus className="size-4 text-muted-foreground/80" />,
        run: () => {
          newWorkspace()
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "new-tile",
        searchTerms: ["new tile", "create tile", "add tile", "split"],
        title: "New tile",
        description: "Add a new tile to current workspace",
        icon: <LayoutPanelTop className="size-4 text-muted-foreground/80" />,
        run: () => {
          newTile("terminal")
          setOpen(false)
        },
      },
      {
        kind: "action",
        value: "new-explorer-tile",
        searchTerms: ["new explorer tile", "file explorer", "browse files"],
        title: "New explorer tile",
        description: "Add a file explorer tile",
        icon: <FolderTree className="size-4 text-muted-foreground/80" />,
        run: () => {
          newTile("explorer")
          setOpen(false)
        },
      },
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
          const w = state.workspaces[state.focusedWs]
          if (w) splitDown(state.focusedWs, w.focusedTile)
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
          if (w) closePane(state.focusedWs, w.focusedTile, w.tiles[w.focusedTile]?.focusedPane ?? 0)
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
          closeTile(state.focusedWs, state.workspaces[state.focusedWs]?.focusedTile ?? 0)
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
        value: `workspace:${ws.uuid}`,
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
          const isFocused = pane.uuid === focusedPaneUuid
          return {
            kind: "action",
            value: `pane:${pane.uuid}`,
            searchTerms: [
              pane.title,
              pane.kind,
              `pane ${pane.uuid}`,
              currentWs.name,
              ...(isFocused ? ["focused", "active"] : []),
            ],
            title: (
              <span className="flex items-center gap-2">
                <span>{pane.title}</span>
                <span className="text-muted-foreground/50 text-[10px] tabular-nums">#{pane.uuid}</span>
                <span className="text-muted-foreground/50 text-[10px] tabular-nums font-mono">{pane.uuid}</span>
                {isFocused && (
                  <span className="text-[10px] bg-accent text-accent-foreground px-1 rounded">active</span>
                )}
              </span>
            ),
            description: `${currentWs.name} / Tile ${ti + 1}`,
            icon: <Icon className="size-4 text-muted-foreground/80" />,
            run: () => {
              focusPaneByUuid(pane.uuid)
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
    focusedPaneUuid,
    newWorkspace,
    newTile,
    splitDown,
    closePane,
    closeTile,
    focusPaneByUuid,
    selectWorkspace,
    toggleOverview,
    toggleSidebar,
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
        "-mx-px not-has-[+[data-slot=command-footer]]:-mb-px relative min-h-0 overflow-hidden rounded-t-xl not-has-[+[data-slot=command-footer]]:rounded-b-2xl border border-b-0 bg-popover bg-clip-padding shadow-xs/5 [clip-path:inset(0_1px)] not-has-[+[data-slot=command-footer]]:[clip-path:inset(0_1px_1px_1px_round_0_0_calc(var(--radius-2xl)-1px)_calc(var(--radius-2xl)-1px))] before:pointer-events-none before:absolute before:inset-0 before:rounded-t-[calc(var(--radius-xl)-1px)] **:data-[slot=scroll-area-scrollbar]:mt-2 [touch-action:pan-y]",
        className,
      )}
      {...props}
    />
  )
}
