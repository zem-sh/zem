import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import { useCommandPaletteStore } from '@/store/command-palette-store'
import { useConnectionStore } from '@/store/connection-store'
import { usePaletteRecencyStore } from '@/store/palette-recency-store'
import { AutocompleteStatus, Kbd, useRestorePaneFocus } from '@zem-sh/ui'
import { AdminDialog } from '@/components/dialog/admin-dialog'
import { PaneLaunchDialog } from '@/components/dialog/pane-launch-dialog'
import { SessionSettingsDialog, SessionToolsDialog } from '@/components/dialog'
import {
  Command,
  CommandDialog,
  CommandDialogPopup,
  CommandEmpty,
  CommandInput,
  CommandList,
  CommandPanel,
} from '@/components/command'
import { PALETTE_ENGINE, PALETTE_VIRTUALIZED } from './flag'
import { DEV_HUD } from './dev-flags'
import { usePaletteExecute } from './execute'
import { useShortcutMap } from './shortcuts'
import { usePaletteSources } from './sources'
import {
  useAddonCatalogInvalidation,
  useAddonCatalogPrefetch,
  usePaneKindsKey,
} from './sources/addon-catalog'
import { filterSources } from './filter-legacy'
import { toEngineGroups, useEngineGroups } from './engine'
import { useFixtureSource } from './fixture'
import { PaletteHud } from './hud'
import { useEngineSuspension, useToggleChord } from './keys'
import { PaletteList, buildPaletteRows } from './list'
import type { PaletteDeps } from './types'

/** Shown while the query is empty, and again when nothing matches. */
const SCOPE_HINTS = '> actions · @ panes · # sessions · = settings'

export function CommandPalette() {
  const open = useCommandPaletteStore((s) => s.open)
  const setOpen = useCommandPaletteStore((s) => s.setOpen)
  const [toolsOpen, setToolsOpen] = useState(false)
  const [toolsTab, setToolsTab] = useState<'tasks' | 'env'>('tasks')
  const [wsSettingsOpen, setWsSettingsOpen] = useState(false)
  const [wsSettingsData, setWsSettingsData] = useState<{ wsId: number; wsName: string }>({
    wsId: 0,
    wsName: '',
  })
  const [launchKind, setLaunchKind] = useState<string | null>(null)
  const [adminOpen, setAdminOpen] = useState(false)

  // The addon catalog is cached app-wide: keep it honest on membership changes
  // and warm it while idle, so opening the palette costs no network.
  useAddonCatalogInvalidation()
  const paneKindsKey = usePaneKindsKey()
  const hasServer = useConnectionStore((s) => s.activeServerId != null)
  useAddonCatalogPrefetch(paneKindsKey, hasServer)

  // Stable identities: every source memo depends on these.
  const onOpenTools = useCallback((tab: 'tasks' | 'env') => {
    setToolsTab(tab)
    setToolsOpen(true)
  }, [])
  const onOpenWsSettings = useCallback((wsId: number, wsName: string) => {
    setWsSettingsData({ wsId, wsName })
    setWsSettingsOpen(true)
  }, [])
  const onOpenAdmin = useCallback(() => {
    setOpen(false)
    setAdminOpen(true)
  }, [setOpen])
  const onOpenLaunch = useCallback(
    (kind: string) => {
      setOpen(false)
      setLaunchKind(kind)
    },
    [setOpen],
  )

  return (
    <>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandPaletteDialog
          onOpenTools={onOpenTools}
          onOpenWsSettings={onOpenWsSettings}
          onOpenAdmin={onOpenAdmin}
          onOpenLaunch={onOpenLaunch}
        />
      </CommandDialog>
      <AdminDialog
        open={adminOpen}
        onOpenChange={setAdminOpen}
        serverAddress={useConnectionStore.getState().getActiveServer()?.address ?? ''}
        serverUuid={useConnectionStore.getState().getActiveServer()?.uuid ?? ''}
        transport={useConnectionStore.getState().getActiveServer()?.transport}
      />
      <SessionToolsDialog open={toolsOpen} onOpenChange={setToolsOpen} tab={toolsTab} />
      <SessionSettingsDialog
        open={wsSettingsOpen}
        onOpenChange={setWsSettingsOpen}
        sessionId={wsSettingsData.wsId}
        sessionName={wsSettingsData.wsName}
      />
      <PaneLaunchDialog
        open={launchKind !== null}
        onOpenChange={(o) => {
          if (!o) setLaunchKind(null)
        }}
        kind={launchKind ?? ''}
      />
    </>
  )
}

interface DialogProps {
  onOpenTools: (tab: 'tasks' | 'env') => void
  onOpenWsSettings: (wsId: number, wsName: string) => void
  onOpenAdmin: () => void
  onOpenLaunch: (kind: string) => void
}

function CommandPaletteDialog({
  onOpenTools,
  onOpenWsSettings,
  onOpenAdmin,
  onOpenLaunch,
}: DialogProps) {
  const open = useCommandPaletteStore((s) => s.open)
  const setOpen = useCommandPaletteStore((s) => s.setOpen)

  useEffect(() => {
    return () => {
      setOpen(false)
    }
  }, [setOpen])

  if (!open) return null

  return (
    <CommandPaletteContent
      onOpenTools={onOpenTools}
      onOpenWsSettings={onOpenWsSettings}
      onOpenAdmin={onOpenAdmin}
      onOpenLaunch={onOpenLaunch}
    />
  )
}

function CommandPaletteContent({
  onOpenTools,
  onOpenWsSettings,
  onOpenAdmin,
  onOpenLaunch,
}: DialogProps) {
  const setOpen = useCommandPaletteStore((s) => s.setOpen)
  // Closing the palette returns the caret to where the user was writing.
  useRestorePaneFocus()
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)

  // The palette owns the keyboard while it is mounted: the engine stands down,
  // and the chord that opened it is matched locally so it can also close.
  useEngineSuspension()
  const close = useCallback(() => setOpen(false), [setOpen])
  useToggleChord(close)

  const shortcutMap = useShortcutMap()
  const deps = useMemo<PaletteDeps>(
    () => ({
      shortcut: (bindingId) => shortcutMap.get(bindingId),
      onOpenTools,
      onOpenWsSettings,
      onOpenAdmin,
      onOpenLaunch,
    }),
    [shortcutMap, onOpenTools, onOpenWsSettings, onOpenAdmin, onOpenLaunch],
  )

  const baseSources = usePaletteSources(deps)
  const fixture = useFixtureSource()
  const sources = useMemo(
    () => (fixture === null ? baseSources : [...baseSources, fixture]),
    [baseSources, fixture],
  )
  const execute = usePaletteExecute(setOpen)

  // Both paths read the same sources; the flag only picks which one renders.
  // The legacy filter is not even computed while the engine is on.
  const engineGroups = useEngineGroups(sources, deferredQuery, PALETTE_ENGINE === 'v2')
  const legacyGroups = useMemo(
    () =>
      PALETTE_ENGINE === 'v1' ? toEngineGroups(filterSources(sources, deferredQuery)) : null,
    [sources, deferredQuery],
  )
  const groups = engineGroups?.groups ?? legacyGroups ?? []
  const ranges = engineGroups?.ranges
  const scope = engineGroups?.query.scope ?? null
  const scopePrefix = engineGroups?.query.scopePrefix ?? null
  const searching =
    engineGroups !== null ? !engineGroups.query.empty : deferredQuery.trim().length > 0
  const shown =
    engineGroups?.shown ?? groups.reduce((sum, group) => sum + group.items.length, 0)
  const total = engineGroups?.total ?? shown
  const hidden = engineGroups?.hidden ?? 0
  const trimmedQuery = deferredQuery.trim()

  // The virtualized list needs the flat row order for the root's `items`.
  const rowModel = useMemo(() => buildPaletteRows(groups), [groups])
  const [highlightedId, setHighlightedId] = useState<string | undefined>(undefined)
  const [mountedRows, setMountedRows] = useState(0)
  const showHud = DEV_HUD && engineGroups !== null

  const inputRef = useRef<HTMLInputElement>(null)
  const togglePin = usePaletteRecencyStore((s) => s.togglePin)

  const clearScope = useCallback(() => {
    setQuery((current) => current.trimStart().slice(1))
    inputRef.current?.focus()
  }, [])

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Escape') {
        setOpen(false)
        return
      }
      // Ctrl+N / Ctrl+P move the highlight. Base UI's input ignores every
      // modified key and exposes no imperative highlight API, so the palette
      // re-dispatches the arrow it does handle — locally, with the engine
      // suspended, so nothing else can see it.
      if (e.ctrlKey && !e.metaKey && !e.altKey) {
        const key = e.key.toLowerCase()
        if (e.shiftKey && key === 'p') {
          // Pin / unpin the highlighted row without running it.
          e.preventDefault()
          e.stopPropagation()
          if (highlightedId !== undefined) togglePin(highlightedId)
          return
        }
        if (!e.shiftKey && (key === 'n' || key === 'p')) {
          e.preventDefault()
          e.stopPropagation()
          e.currentTarget.dispatchEvent(
            new globalThis.KeyboardEvent('keydown', {
              key: key === 'n' ? 'ArrowDown' : 'ArrowUp',
              bubbles: true,
              cancelable: true,
            }),
          )
        }
      }
    },
    [setOpen, highlightedId, togglePin],
  )

  const placeholder =
    scope !== null
      ? `Search ${scope}...`
      : query.trimStart().startsWith('>')
        ? 'Search actions...'
        : 'Search commands, sessions, and panes...'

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
        items={PALETTE_VIRTUALIZED ? rowModel.itemIds : undefined}
        mode="none"
        onItemHighlighted={
          PALETTE_VIRTUALIZED
            ? (value) => setHighlightedId(typeof value === 'string' ? value : undefined)
            : undefined
        }
        onValueChange={setQuery}
        value={query}
        virtualized={PALETTE_VIRTUALIZED}
      >
        <CommandInput ref={inputRef} placeholder={placeholder} onKeyDown={handleKeyDown} />
        {/* Scope chip / scope hints and a live count. Always rendered so the
            list below never jumps between queries, and fixed at one line tall:
            the chip is taller than the hint text, so without a hard height the
            row would grow by a few pixels whenever a scope is active.
            `relative` is required: the popup paints an absolutely positioned
            backdrop layer over its in-flow children, so an unpositioned row is
            laid out but never visible. */}
        <div className="relative mb-1.5 flex h-5 shrink-0 items-center justify-between gap-2 overflow-hidden px-3 text-xs text-muted-foreground">
          {scope !== null ? (
            <button
              type="button"
              className="flex h-5 items-center gap-1 rounded bg-accent px-1.5 text-accent-foreground"
              onMouseDown={(e) => e.preventDefault()}
              onClick={clearScope}
              title="Clear scope"
            >
              <span className="font-mono">{scopePrefix}</span>
              <span>{scope}</span>
            </button>
          ) : searching ? (
            <span />
          ) : (
            <span>{SCOPE_HINTS}</span>
          )}
          {(searching || hidden > 0) && (
            <span className="tabular-nums">
              {shown}/{total}
            </span>
          )}
        </div>
        <CommandPanel className="border-border bg-secondary p-0">
          <CommandList className="p-0">
            {groups.length === 0 ? (
              <CommandEmpty>
                <div className="flex flex-col items-center gap-1.5 py-8 text-center text-sm text-muted-foreground">
                  <span>
                    {trimmedQuery
                      ? `No matches for “${trimmedQuery}”.`
                      : 'No commands available.'}
                  </span>
                  {scope !== null ? (
                    <button
                      type="button"
                      className="rounded bg-accent px-1.5 py-0.5 text-accent-foreground text-xs"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={clearScope}
                    >
                      Clear the {scope} scope
                    </button>
                  ) : (
                    <span className="text-xs">{SCOPE_HINTS}</span>
                  )}
                </div>
              </CommandEmpty>
            ) : (
              <PaletteList
                model={rowModel}
                groups={groups}
                ranges={ranges}
                virtualized={PALETTE_VIRTUALIZED}
                query={deferredQuery}
                highlightedId={highlightedId}
                onExecute={execute}
                onMountedRowsChange={showHud ? setMountedRows : undefined}
              />
            )}
          </CommandList>
        </CommandPanel>
        {showHud && engineGroups !== null && (
          <PaletteHud
            docs={engineGroups.size}
            buildMs={engineGroups.buildMs}
            timings={engineGroups.timings}
            rows={rowModel.rows.length}
            mounted={PALETTE_VIRTUALIZED ? mountedRows : rowModel.rows.length}
            matches={engineGroups.total}
          />
        )}
        {/* A sibling of the panel, not a child: when the popup reaches its max
            height the panel shrinks and its list scrolls, while this row keeps
            its own height instead of being clipped away with the panel. */}
        <div
          data-slot="command-footer"
          className="relative flex shrink-0 items-center justify-between gap-2 border-t border-border bg-secondary px-3 py-2 text-xs text-muted-foreground"
        >
          {/* Kept mounted even when empty: screen readers announce changes. */}
          <AutocompleteStatus className="p-0">
            {searching || hidden > 0
              ? `${shown} result${shown === 1 ? '' : 's'}${hidden > 0 ? ` · ${hidden} hidden` : ''}`
              : ''}
          </AutocompleteStatus>
          <span className="min-w-0 truncate">
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> navigate · <Kbd>Enter</Kbd> run · <Kbd>Ctrl N</Kbd>/
            <Kbd>Ctrl P</Kbd> next/previous · <Kbd>Ctrl Shift P</Kbd> pin · <Kbd>Esc</Kbd> close
          </span>
        </div>
      </Command>
    </CommandDialogPopup>
  )
}
