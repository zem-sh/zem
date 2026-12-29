import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import { AnimatePresence, motion, type Variants } from 'motion/react'
import { useCommandPaletteStore } from '@/store/command-palette-store'
import { useConnectionStore } from '@/store/connection-store'
import { useAddonOperationDialogStore } from '@/store/addon-operation-dialog-store'
import { usePaletteRecencyStore } from '@/store/palette-recency-store'
import { AutocompleteStatus, Icon, Kbd, useRestorePaneFocus } from '@zem-sh/ui'
import { Cancel01Icon, Search01Icon } from '@hugeicons/core-free-icons'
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
import { AddonOperationView } from './operation-view'
import { PaletteViewTransition } from './view-transition'
import type { PaletteDeps } from './types'
import { cn } from '@/lib/utils'

// The palette list and an add-on operation are two views of the same popup.
// Forward (list -> operation) pushes the list out to the left, back pops it in
// from the left; the shared spring-style curve matches the app's motion.
const PALETTE_VIEW_VARIANTS: Variants = {
  initial: { opacity: 0, x: -24 },
  animate: {
    opacity: 1,
    x: 0,
    transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
  },
  exit: {
    opacity: 0,
    x: -24,
    transition: { duration: 0.15, ease: [0.4, 0, 1, 1] },
  },
}

const OPERATION_VIEW_VARIANTS: Variants = {
  initial: { opacity: 0, x: 24 },
  animate: {
    opacity: 1,
    x: 0,
    transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
  },
  exit: {
    opacity: 0,
    x: 24,
    transition: { duration: 0.15, ease: [0.4, 0, 1, 1] },
  },
}

/** Shown while the query is empty, and again when nothing matches. */
const SCOPE_HINTS = [
  { prefix: '>', label: 'Actions' },
  { prefix: '@', label: 'Panes' },
  { prefix: '#', label: 'Sessions' },
  { prefix: '=', label: 'Settings' },
] as const

function ScopeHints({
  onSelect,
  className,
}: {
  onSelect: (prefix: string) => void
  className?: string
}) {
  return (
    <div className={cn('flex items-center gap-0.5', className)}>
      {SCOPE_HINTS.map((hint) => (
        <button
          key={hint.prefix}
          type="button"
          className="flex h-5 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted-foreground transition-colors outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
          title={`Search ${hint.label.toLowerCase()}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSelect(hint.prefix)}
        >
          <span className="font-mono text-[10px] text-muted-foreground/60">{hint.prefix}</span>
          <span>{hint.label}</span>
        </button>
      ))}
    </div>
  )
}

function FooterHint({
  groups,
  label,
  className,
}: {
  groups: readonly (readonly string[])[]
  label: string
  className?: string
}) {
  return (
    <span className={cn('flex shrink-0 items-center gap-1', className)}>
      <span className="flex items-center gap-2">
        {groups.map((keys, index) => (
          <span key={index} className="flex items-center gap-0.5">
            {keys.map((key) => (
              <Kbd
                key={key}
                className="h-[18px] min-w-[18px] rounded-md px-1 text-[9px] text-muted-foreground"
              >
                {key}
              </Kbd>
            ))}
          </span>
        ))}
      </span>
      <span className="text-[10px] text-muted-foreground/80">{label}</span>
    </span>
  )
}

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
      <CommandDialog
        open={open}
        onOpenChange={(next, details) => {
          // Esc steps back from an add-on operation to the palette list; a
          // second Esc (or a backdrop click) closes the palette.
          if (
            !next &&
            details.reason === 'escape-key' &&
            useAddonOperationDialogStore.getState().request
          ) {
            useAddonOperationDialogStore.getState().closeOperation()
            return
          }
          setOpen(next)
        }}
      >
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
  const operationRequest = useAddonOperationDialogStore((s) => s.request)
  const closeOperation = useAddonOperationDialogStore((s) => s.closeOperation)

  // The palette owns the keyboard while it is mounted: the engine stands down,
  // and the chord that opened it is matched locally so it can also close.
  useEngineSuspension()
  const close = useCallback(() => setOpen(false), [setOpen])
  useToggleChord(close)

  // Closing the palette drops the operation view so the next open starts on
  // the list instead of a stale operation.
  useEffect(() => {
    return () => {
      useAddonOperationDialogStore.getState().closeOperation()
    }
  }, [])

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
  const queryText =
    scopePrefix !== null && trimmedQuery.startsWith(scopePrefix)
      ? trimmedQuery.slice(scopePrefix.length).trim()
      : trimmedQuery

  // The virtualized list needs the flat row order for the root's `items`.
  const rowModel = useMemo(() => buildPaletteRows(groups), [groups])
  const [highlightedId, setHighlightedId] = useState<string | undefined>(undefined)
  const [mountedRows, setMountedRows] = useState(0)
  const showHud = DEV_HUD && engineGroups !== null

  const inputRef = useRef<HTMLInputElement>(null)
  const togglePin = usePaletteRecencyStore((s) => s.togglePin)

  const clearScope = useCallback(() => {
    setQuery((current) => current.trimStart().slice(1).trimStart())
    inputRef.current?.focus()
  }, [])
  const applyScope = useCallback((prefix: string) => {
    setQuery(`${prefix} `)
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
      <PaletteViewTransition>
        <AnimatePresence mode="popLayout" initial={false}>
          {operationRequest ? (
            <motion.div
              key={`operation-${operationRequest.id}`}
              data-view="operation"
              variants={OPERATION_VIEW_VARIANTS}
              initial="initial"
              animate="animate"
              exit="exit"
              className="flex h-full min-h-0 flex-col"
            >
              <AddonOperationView
                request={operationRequest}
                onBack={closeOperation}
                onClose={close}
              />
            </motion.div>
          ) : (
            <motion.div
              key="palette"
              data-view="palette"
              variants={PALETTE_VIEW_VARIANTS}
              initial="initial"
              animate="animate"
              exit="exit"
              className="flex h-full min-h-0 flex-col"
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
                <div className="relative flex h-6 shrink-0 items-center justify-between gap-2 overflow-hidden px-3 text-[11px] text-muted-foreground">
                  {scope !== null ? (
                    <button
                      type="button"
                      className="flex h-5 items-center gap-1.5 rounded-md bg-foreground/[0.06] px-1.5 text-foreground transition-colors outline-none hover:bg-foreground/10 focus-visible:ring-1 focus-visible:ring-ring"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={clearScope}
                      title="Clear scope"
                    >
                      <span className="font-mono text-muted-foreground">{scopePrefix}</span>
                      <span className="capitalize">{scope}</span>
                      <Icon icon={Cancel01Icon} size="xs" className="text-muted-foreground" />
                    </button>
                  ) : searching ? (
                    <span />
                  ) : (
                    <div className="flex min-w-0 items-center gap-1">
                      <span className="mr-1 text-[10px] font-medium tracking-wider text-muted-foreground/60 uppercase">
                        Jump to
                      </span>
                      <ScopeHints onSelect={applyScope} />
                    </div>
                  )}
                  {(searching || hidden > 0) && (
                    <span className="shrink-0 text-[10px] text-muted-foreground/70 tabular-nums">
                      {hidden > 0 ? `${shown} of ${total}` : `${shown} result${shown === 1 ? '' : 's'}`}
                    </span>
                  )}
                </div>
                <CommandPanel>
                  <CommandList>
                    {groups.length === 0 ? (
                      <CommandEmpty>
                        <div className="flex flex-col items-center gap-3 py-10 text-center text-muted-foreground">
                          <div className="flex size-10 items-center justify-center rounded-full bg-foreground/[0.05] text-muted-foreground/80">
                            <Icon icon={Search01Icon} size="xl" />
                          </div>
                          <div className="flex flex-col gap-1">
                            <span className="text-sm text-foreground/80">
                              {queryText
                                ? `No matches for “${queryText}”.`
                                : scope !== null
                                  ? `No ${scope} available.`
                                  : 'No commands available.'}
                            </span>
                            <span className="text-[11px] text-muted-foreground/70">
                              {queryText
                                ? 'Try a different search or scope.'
                                : scope !== null
                                  ? `Clear the ${scope} scope to search everything.`
                                  : 'Open a session to see its commands here.'}
                            </span>
                          </div>
                          {scope !== null ? (
                            <button
                              type="button"
                              className="rounded-md bg-foreground/[0.06] px-2 py-1 text-[11px] text-foreground transition-colors outline-none hover:bg-foreground/10 focus-visible:ring-1 focus-visible:ring-ring"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={clearScope}
                            >
                              Clear the {scope} scope
                            </button>
                          ) : (
                            <ScopeHints onSelect={applyScope} />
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
                  className="relative flex shrink-0 items-center justify-between gap-3 border-t border-border bg-secondary px-3 py-2 text-muted-foreground"
                >
                  {/* Kept mounted even when empty: screen readers announce changes. */}
                  <AutocompleteStatus className="sr-only p-0">
                    {searching || hidden > 0
                      ? `${shown} result${shown === 1 ? '' : 's'}${hidden > 0 ? ` · ${hidden} hidden` : ''}`
                      : ''}
                  </AutocompleteStatus>
                  <div className="flex min-w-0 flex-1 items-center justify-end gap-4" aria-hidden="true">
                    <FooterHint groups={[['↑', 'Ctrl P'], ['↓', 'Ctrl N']]} label="Navigate" />
                    <FooterHint groups={[['Enter']]} label="Run" />
                    <FooterHint groups={[['Ctrl Shift P']]} label="Pin" className="hidden lg:flex" />
                    <FooterHint groups={[['Esc']]} label="Close" />
                  </div>
                </div>
              </Command>
            </motion.div>
          )}
        </AnimatePresence>
      </PaletteViewTransition>
    </CommandDialogPopup>
  )
}
