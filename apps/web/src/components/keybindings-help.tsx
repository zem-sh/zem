import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { useRebind } from '@/lib/keybinding-rebind'
import { useRegistrySnapshot, formatChord, type Binding } from '@zem-sh/keybinding'
import { useDialogStore } from '@/store/dialog-store'

import { Edit03Icon, RotateCcwIcon, Search01Icon } from '@hugeicons/core-free-icons'
import { Icon, Dialog, DialogContent, DialogTitle, Input, Kbd, KbdGroup, Button } from '@zem-sh/ui'

/** How far one arrow press walks the list — a couple of rows, so holding the
 *  key scrolls at a readable pace. */
const ARROW_SCROLL_PX = 96

/** Vertical gap between cards (`gap-3`), added to every measured height. */
const CARD_GAP_PX = 12

/** The group pinned to the top of the right column. */
const PINNED_GROUP = 'layout'

/** Section every pane-kind command ("New Terminal pane", …) is merged into. */
const PANE_GROUP = 'New pane'

/** Below this rendered width the cards stack in one column — the dialog is
 *  `max-w-4xl`, so this is about the space it actually got, not the viewport
 *  (a zoomed or narrow window must not silently collapse the reference). */
const MIN_TWO_COLUMN_PX = 520

interface Group {
  label: string
  bindings: Binding[]
}

function ChordView({ binding }: { binding: Binding }) {
  return (
    <KbdGroup>
      {binding.keys.map((chord, i) => (
        <Kbd key={i}>{formatChord(chord).join('')}</Kbd>
      ))}
    </KbdGroup>
  )
}

/**
 * Scope and source chips, shown only where they differ from the app-wide
 * default (global / builtin) — every row carries those, so badging them would
 * be noise. `local:<paneId>` scopes collapse to `local`.
 */
function BindingTags({ binding }: { binding: Binding }) {
  const scope = binding.scope.startsWith('local') ? 'local' : binding.scope
  const source = binding.source ?? 'builtin'
  const tags = [scope === 'global' ? null : scope, source === 'builtin' ? null : source]
    .filter((tag): tag is string => tag !== null)
  if (tags.length === 0) return null
  return (
    <>
      {tags.map(tag => (
        <span
          key={tag}
          className="shrink-0 rounded border border-border/60 px-1 text-[9px] font-medium uppercase tracking-wide text-muted-foreground"
        >
          {tag}
        </span>
      ))}
    </>
  )
}

function KeybindingRow({ binding, overridden }: { binding: Binding; overridden: boolean }) {
  const { rebind, reset } = useRebind(binding)

  return (
    <div className="group flex items-center gap-2 px-3 py-1 transition-colors hover:bg-muted/40">
      <span className="min-w-0 flex-1 text-[11px] text-foreground">{binding.description}</span>
      <BindingTags binding={binding} />
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={rebind}
        title="Rebind"
        className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
      >
        <Icon icon={Edit03Icon} size="sm" className="text-muted-foreground hover:text-foreground" />
      </Button>
      <div className={overridden ? 'rounded border border-primary/40 bg-background/40' : 'rounded border border-border/40 bg-background/40'}>
        <ChordView binding={binding} />
      </div>
      {overridden && (
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={reset}
          title="Reset to default"
          className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
        >
          <Icon icon={RotateCcwIcon} size="sm" className="text-muted-foreground hover:text-foreground" />
        </Button>
      )}
    </div>
  )
}

function KeybindingGroupCard({
  label,
  bindings,
  overriddenIds,
}: {
  label: string
  bindings: Binding[]
  overriddenIds: Set<string>
}) {
  return (
    <section>
      <div className="mb-1 flex items-baseline justify-between gap-2 px-1">
        <h3 className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{label}</h3>
        <span className="text-[10px] text-muted-foreground tabular-nums">{bindings.length}</span>
      </div>
      <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {bindings.map(binding => (
          <KeybindingRow key={binding.id} binding={binding} overridden={overriddenIds.has(binding.id)} />
        ))}
      </div>
    </section>
  )
}

/**
 * Assign each group to a column by measured height, with the pinned group held
 * at the top of the right one.
 *
 * CSS multi-column can pin a card (`break-before: column`) but then the columns
 * stop balancing and the shorter one ends in whitespace, so the split is
 * computed here instead: the pinned card opens the right column and every other
 * group goes to whichever column is currently shorter.
 */
function assignSides(groups: Group[], heights: Map<string, number>): Record<string, 'left' | 'right'> {
  const pinned = groups.find(group => group.label.toLowerCase() === PINNED_GROUP)
  const sides: Record<string, 'left' | 'right'> = {}
  let left = 0
  let right = pinned ? (heights.get(pinned.label) ?? 0) + CARD_GAP_PX : 0
  if (pinned) sides[pinned.label] = 'right'
  for (const group of groups) {
    if (group === pinned) continue
    const height = (heights.get(group.label) ?? 0) + CARD_GAP_PX
    if (left <= right) {
      sides[group.label] = 'left'
      left += height
    } else {
      sides[group.label] = 'right'
      right += height
    }
  }
  return sides
}

/**
 * Two columns packed by rendered card height. Every group stays rendered — in
 * the left column until the measurement pass assigns it — so heights are always
 * readable in the same commit, and the `useLayoutEffect` re-assignment lands
 * before the browser paints.
 */
function usePinnedColumns(groups: Group[]) {
  const cardRefs = useRef(new Map<string, HTMLDivElement>())
  const [sides, setSides] = useState<Record<string, 'left' | 'right'>>({})
  const [rowEl, setRowEl] = useState<HTMLDivElement | null>(null)
  const [rowWidth, setRowWidth] = useState(0)

  // The dialog renders its popup only while open, so the row mounts on open and
  // unmounts on close — that is when heights first become measurable, which is
  // why the measurement below keys on `rowEl` and not on the group list alone.
  // Column width also drives height (descriptions wrap), so re-pack on resize.
  useEffect(() => {
    if (!rowEl) return
    const observer = new ResizeObserver(([entry]) => setRowWidth(entry?.contentRect.width ?? 0))
    observer.observe(rowEl)
    return () => observer.disconnect()
  }, [rowEl])

  const twoColumn = rowWidth >= MIN_TWO_COLUMN_PX

  useLayoutEffect(() => {
    const heights = new Map<string, number>()
    for (const [label, el] of cardRefs.current) heights.set(label, el.offsetHeight)
    // Nothing rendered (dialog closed, or a filter matched nothing): keep the
    // last split instead of collapsing every card into one column on an empty
    // measurement.
    if (heights.size === 0) return
    setSides(prev => {
      const next = twoColumn
        ? assignSides(groups, heights)
        : Object.fromEntries(groups.map(group => [group.label, 'left' as const]))
      return groups.every(group => prev[group.label] === next[group.label]) ? prev : next
    })
  }, [groups, rowEl, rowWidth, twoColumn])

  const pinned = twoColumn ? groups.find(group => group.label.toLowerCase() === PINNED_GROUP) : undefined
  const left = twoColumn ? groups.filter(group => sides[group.label] !== 'right') : groups
  const right = twoColumn
    ? [
      ...(pinned ? [pinned] : []),
      ...groups.filter(group => sides[group.label] === 'right' && group !== pinned),
    ]
    : []

  const setCardRef = (label: string) => (el: HTMLDivElement | null) => {
    if (el) cardRefs.current.set(label, el)
    else cardRefs.current.delete(label)
  }

  return { twoColumn, left, right, setCardRef, setRowEl }
}

function matches(binding: Binding, groupLabel: string, query: string) {
  return (
    binding.description.toLowerCase().includes(query) ||
    groupLabel.toLowerCase().includes(query) ||
    binding.scope.toLowerCase().includes(query) ||
    (binding.source ?? 'builtin').includes(query) ||
    binding.keys.some(chord => formatChord(chord).join('').toLowerCase().includes(query))
  )
}

export function KeybindingsHelp({
  open,
  onOpenChange,
  paneId = null,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Scope the reference to one pane's own bindings (`local:<paneId>`). */
  paneId?: number | null
}) {
  const [search, setSearch] = useState('')
  const engine = getKeybindingEngine()
  // Live registry: panes install asynchronously, so the dialog must re-render
  // when bindings appear rather than snapshotting once.
  const { bindings, overrides } = useRegistrySnapshot(engine.registry)
  const overriddenIds = useMemo(() => new Set(Object.keys(overrides)), [overrides])
  const keyCaptureOpen = useDialogStore(s => s.keyCapture.open)
  const inputRef = useRef<HTMLInputElement>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)

  // ZEMX is a derived sticky-focus layer: `zemx:<id>` twins of the single-chord
  // bindings plus `zemx:enter`. Listing them would repeat every layout row, so
  // the reference shows only what the leader key does.
  const listed = useMemo(
    () => bindings.filter(b => !b.id.startsWith('zemx:') && (paneId == null || b.scope === `local:${paneId}`)),
    [bindings, paneId],
  )

  const groups = useMemo(() => {
    const groupMap = new Map<string, Binding[]>()
    for (const binding of listed) {
      // Every pane-kind command ("New Terminal pane", "New Markdown Notes pane",
      // …) arrives in its own group named after the pane. The reference lists
      // them as one section instead of a card per pane kind.
      const label = binding.source === 'pane' ? PANE_GROUP : binding.group || 'General'
      const group = groupMap.get(label) ?? []
      group.push(binding)
      groupMap.set(label, group)
    }
    return Array.from(groupMap.entries()).map(([label, groupBindings]) => ({
      label,
      bindings: groupBindings,
    }))
  }, [listed])

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return groups
    return groups
      .map(group => ({
        ...group,
        bindings: group.bindings.filter(b => matches(b, group.label, query)),
      }))
      .filter(group => group.bindings.length > 0)
  }, [groups, search])

  const searching = search.trim().length > 0
  const visible = useMemo(() => filtered.reduce((n, group) => n + group.bindings.length, 0), [filtered])
  const { twoColumn, left, right, setCardRef, setRowEl } = usePinnedColumns(filtered)

  useEffect(() => {
    if (!open) setSearch('')
  }, [open])

  // A modal reference owns the keyboard. Pane-local scopes stay active behind a
  // dialog (the explorer's arrows and Escape, for one), and the engine listens
  // on window capture before this dialog can — those bindings would claim the
  // very keys used here to scroll and close. Suspend while open, and again once
  // the capture modal hands the keyboard back (it resumes in its own cleanup).
  useEffect(() => {
    if (!open || keyCaptureOpen) return
    engine.suspend()
    return () => engine.resume()
  }, [open, keyCaptureOpen, engine])

  // Filtering shrinks the list under the viewport, so start each new query from
  // the top instead of leaving the scroller parked in now-empty space.
  useEffect(() => {
    scrollerRef.current?.scrollTo({ top: 0 })
  }, [search])

  // The dialog moves focus into the popup on open, which can land after a plain
  // `autoFocus`, so claim the filter once the frame after mount too.
  useEffect(() => {
    if (!open) return
    const id = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(id)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      // The keystroke-capture modal owns the keyboard while it records.
      if (keyCaptureOpen) return
      // Something upstream already claimed this chord.
      if (e.defaultPrevented) return

      if (e.key === 'Escape' && searching) {
        // First Escape clears the filter; the next one closes the dialog.
        e.preventDefault()
        e.stopPropagation()
        setSearch('')
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        inputRef.current?.focus()
        inputRef.current?.select()
        return
      }
      const plain = !e.metaKey && !e.ctrlKey && !e.altKey
      if (plain && e.key === '/' && e.target !== inputRef.current) {
        e.preventDefault()
        inputRef.current?.focus()
        return
      }
      // A single-line input has no vertical caret movement to lose, so the
      // arrows walk the list whether or not the filter has focus.
      if (plain && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault()
        scrollerRef.current?.scrollBy({
          top: e.key === 'ArrowDown' ? ARROW_SCROLL_PX : -ARROW_SCROLL_PX,
        })
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, searching, keyCaptureOpen])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl h-[calc(70vh/var(--app-zoom))] overflow-hidden flex flex-col p-0 gap-0" showCloseButton>
        <DialogTitle className="sr-only">Keyboard shortcuts</DialogTitle>
        {/* pr-12 clears the absolutely positioned close button. */}
        <div className="flex shrink-0 items-center gap-2 border-b border-border/60 py-2 pl-3 pr-12">
          <div className="flex-1">
            <Input
              ref={inputRef}
              autoFocus
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Filter keybindings…"
              aria-label="Filter keybindings"
              startAddon={<Icon icon={Search01Icon} size="md" />}
              endAddon={<Kbd>⌘F</Kbd>}
              className="h-9 text-sm"
            />
          </div>
        </div>
        <div ref={scrollerRef} className="flex-1 overflow-auto px-3 py-3 scrollbar-none">
          {filtered.length === 0 ? (
            <p className="mt-8 text-center text-xs text-muted-foreground">
              {searching ? 'No keybindings match your search.' : 'No keybindings registered.'}
            </p>
          ) : (
            <div
              ref={setRowEl}
              className={twoColumn ? 'flex flex-row items-start gap-3' : 'flex flex-col gap-3'}
            >
              {(twoColumn ? [left, right] : [left]).map((column, i) => (
                <div
                  key={i}
                  className={twoColumn ? 'flex min-w-0 flex-1 flex-col gap-3' : 'flex min-w-0 flex-col gap-3'}
                >
                  {column.map(group => (
                    <div key={group.label} ref={setCardRef(group.label)}>
                      <KeybindingGroupCard
                        label={group.label}
                        bindings={group.bindings}
                        overriddenIds={overriddenIds}
                      />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
