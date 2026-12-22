import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Cancel01Icon, Search01Icon } from '@hugeicons/core-free-icons'
import {
  createIndex,
  toSegments,
  type RangeMap,
  type SearchDoc,
  type TextRange,
} from '@zem-sh/command-search'
import { LoadingIndicator } from '@/components/loading-indicator'
import { useIsMobile } from '@/hooks/use-mobile'
import { TrafficLights } from '@/components/traffic-lights'
import { cn } from '@/lib/utils'
import { revealInHorizontalStrip, scrollHorizontalStripOnWheel } from '@/lib/scroll-strip'
import { Icon, IconProps, Dialog, DialogContent, DialogTitle, Input } from '@zem-sh/ui'

export interface DialogNavItem {
  value: string
  label: string
  icon?: IconProps['icon']
  section?: string
}

/** One searchable setting inside a navigable dialog. */
export interface DialogSearchItem {
  /** Stable, unique within the dialog. */
  id: string
  /** The nav tab that renders this setting. */
  tab: string
  title: string
  description?: string
  keywords?: readonly string[]
  /** Sub-group heading inside the tab, e.g. "NOTIFICATIONS". */
  section?: string
  /** `data-dialog-item` value of the rendered row to scroll to and highlight. */
  targetId?: string
}

interface DialogLayoutProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  subtitle?: string
  navItems: DialogNavItem[]
  activeTab: string
  onTabChange: (tab: string) => void
  loading?: boolean
  /** Every setting across the dialog's tabs, for the sidebar search. */
  searchItems?: readonly DialogSearchItem[]
  searchPlaceholder?: string
  className?: string
  children: React.ReactNode
}

interface SearchResultRow {
  item: DialogSearchItem
  ranges: RangeMap
}

interface SearchResultGroup {
  tab: string
  label: string
  icon?: IconProps['icon']
  items: SearchResultRow[]
}

function HighlightedText({ text, ranges }: { text: string; ranges?: readonly TextRange[] }) {
  const segments = useMemo(() => toSegments(text, ranges ?? []), [text, ranges])
  return (
    <>
      {segments.map((segment, index) =>
        segment.match ? (
          <span key={index} className="font-semibold text-foreground">
            {segment.text}
          </span>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  )
}

/** Shared two-column shell for all large, navigable dialogs. */
export function DialogLayout({
  open,
  onOpenChange,
  title,
  subtitle,
  navItems,
  activeTab,
  onTabChange,
  loading,
  searchItems,
  searchPlaceholder,
  className,
  children,
}: DialogLayoutProps) {
  const isMobile = useIsMobile()
  const contentRef = useRef<HTMLDivElement>(null)
  const sectionNavRef = useRef<HTMLElement>(null)
  const activeResultRef = useRef<HTMLButtonElement>(null)
  const [query, setQuery] = useState('')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [pendingTarget, setPendingTarget] = useState<{ id: string; nonce: number } | null>(null)

  const navByValue = useMemo(() => new Map(navItems.map((item) => [item.value, item])), [navItems])
  // A dialog without a catalog can still search its own pages.
  const items = useMemo<readonly DialogSearchItem[]>(
    () =>
      searchItems ??
      navItems.map((nav) => ({
        id: `nav:${nav.value}`,
        tab: nav.value,
        title: nav.label,
        description: nav.section,
      })),
    [searchItems, navItems],
  )
  const itemById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])

  const docs = useMemo<SearchDoc[]>(
    () =>
      items.map((item, order) => ({
        id: item.id,
        title: item.title,
        description: item.description,
        keywords: item.keywords,
        group: navByValue.get(item.tab)?.label ?? item.tab,
        meta: item.section ? { section: item.section } : undefined,
        order,
      })),
    [items, navByValue],
  )

  const searchIndex = useMemo(() => createIndex(docs, { limit: 200 }), [docs])

  const trimmedQuery = query.trim()
  const searching = trimmedQuery.length > 0

  const groups = useMemo<SearchResultGroup[]>(() => {
    if (!searching) return []
    const result = searchIndex.search(trimmedQuery, {
      limit: 120,
      highlightFields: ['title', 'description'],
    })
    if (result.query.empty) return []

    const byTab = new Map<string, SearchResultGroup>()
    for (const scored of result.items) {
      const item = itemById.get(scored.id)
      if (item === undefined) continue
      const nav = navByValue.get(item.tab)
      let group = byTab.get(item.tab)
      if (group === undefined) {
        group = {
          tab: item.tab,
          label: nav?.label ?? item.tab,
          icon: nav?.icon,
          items: [],
        }
        byTab.set(item.tab, group)
      }
      group.items.push({ item, ranges: scored.ranges })
    }
    return Array.from(byTab.values())
  }, [searchIndex, trimmedQuery, searching, itemById, navByValue])

  const flatRows = useMemo(
    () =>
      groups.flatMap((group) =>
        group.items.map((row) => ({ key: row.item.id, tab: group.tab, row })),
      ),
    [groups],
  )

  const activeKey =
    selectedKey !== null && flatRows.some((row) => row.key === selectedKey)
      ? selectedKey
      : flatRows[0]?.key ?? null

  useEffect(() => {
    if (!open) {
      setQuery('')
      setSelectedKey(null)
      setPendingTarget(null)
    }
  }, [open])

  // Scroll the chosen setting into view once its tab has rendered. Some pages
  // load their data asynchronously, so retry briefly before giving up.
  useEffect(() => {
    if (!pendingTarget || loading) return
    let cancelled = false
    let attempts = 0
    let timer: ReturnType<typeof setTimeout>
    const tryReveal = () => {
      if (cancelled) return
      const root = contentRef.current
      const element =
        root === null
          ? undefined
          : Array.from(root.querySelectorAll<HTMLElement>('[data-dialog-item]')).find(
              (candidate) => candidate.dataset.dialogItem === pendingTarget.id,
            )
      if (element !== undefined) {
        element.scrollIntoView({ block: 'center', behavior: 'smooth' })
        if (
          typeof element.animate === 'function' &&
          !window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ) {
          element.animate(
            [
              { boxShadow: '0 0 0 2px color-mix(in srgb, var(--ring) 75%, transparent)' },
              { boxShadow: '0 0 0 2px transparent' },
            ],
            { duration: 1600, easing: 'ease-out' },
          )
        }
        setPendingTarget(null)
        return
      }
      if (attempts++ < 24) {
        timer = setTimeout(tryReveal, 50)
      } else {
        setPendingTarget(null)
        contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
      }
    }
    timer = setTimeout(tryReveal, 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [pendingTarget, activeTab, loading])

  useEffect(() => {
    activeResultRef.current?.scrollIntoView({ block: 'nearest' })
  }, [activeKey])

  // Keep the active section visible in the mobile tab strip, including when it
  // changes via search, a saved tab, or the dialog reopening.
  useLayoutEffect(() => {
    const nav = sectionNavRef.current
    if (isMobile && !searching) {
      revealInHorizontalStrip(nav, nav?.querySelector<HTMLElement>('[aria-current="page"]') ?? null)
    }
  }, [isMobile, searching, activeTab, navItems.length, open])

  useEffect(() => {
    const nav = sectionNavRef.current
    if (!isMobile || nav === null) return
    const onWheel = (event: WheelEvent) => scrollHorizontalStripOnWheel(nav, event)
    const observer = new ResizeObserver(() => {
      revealInHorizontalStrip(nav, nav.querySelector<HTMLElement>('[aria-current="page"]'))
    })
    observer.observe(nav)
    nav.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      observer.disconnect()
      nav.removeEventListener('wheel', onWheel)
    }
  }, [isMobile, searching, open])

  const scrollContentToTop = () => {
    const root = contentRef.current
    if (root === null) return
    requestAnimationFrame(() => root.scrollTo({ top: 0, behavior: 'smooth' }))
  }

  const openTab = (tab: string) => {
    setQuery('')
    setSelectedKey(null)
    setPendingTarget(null)
    onTabChange(tab)
    scrollContentToTop()
  }

  const openResult = (item: DialogSearchItem) => {
    setQuery('')
    setSelectedKey(null)
    onTabChange(item.tab)
    if (item.targetId !== undefined) {
      setPendingTarget({ id: item.targetId, nonce: Date.now() })
    } else {
      setPendingTarget(null)
      scrollContentToTop()
    }
  }

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && query.length > 0) {
      event.preventDefault()
      event.stopPropagation()
      event.nativeEvent.stopImmediatePropagation()
      setQuery('')
      setSelectedKey(null)
      return
    }
    if (flatRows.length === 0) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const currentIndex = activeKey === null ? -1 : flatRows.findIndex((row) => row.key === activeKey)
      const delta = event.key === 'ArrowDown' ? 1 : -1
      const next = Math.max(0, Math.min(flatRows.length - 1, currentIndex + delta))
      if (event.key === 'ArrowUp' && currentIndex === -1) {
        setSelectedKey(flatRows[flatRows.length - 1]!.key)
      } else {
        setSelectedKey(flatRows[next]!.key)
      }
      return
    }
    if (event.key === 'Enter' && activeKey !== null) {
      event.preventDefault()
      const row = flatRows.find((candidate) => candidate.key === activeKey)
      if (row !== undefined) openResult(row.row.item)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        // Without this the search box is the first tabbable element and gets
        // focused on open. Focus the popup itself so the sidebar stays quiet.
        initialFocus={() => contentRef.current?.parentElement ?? false}
        className={cn(
          'w-full h-[calc(var(--app-vh)_-_1rem)] overflow-hidden flex p-0 gap-0 bg-secondary',
          // Direction is set from the app breakpoint rather than a `sm:` variant:
          // the popup base already sets `flex-col`, and a media-query override of
          // the same property depends on utility emit order to win.
          isMobile
            ? 'flex-col !top-0 !left-0 !h-[var(--app-vh)] !w-[var(--app-vw)] !max-w-none !translate-x-0 !translate-y-0 !rounded-none'
            : 'flex-row sm:max-w-6xl sm:h-[calc(50vh/var(--app-zoom))]',
          className,
        )}
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <div className={cn('flex min-h-0 shrink-0 flex-col bg-background', !isMobile && 'w-60 border-r border-border')}>
          <div className={cn('flex flex-col gap-2 px-2 pb-4 pt-3', !isMobile && 'sm:pt-4')}>
            <div className={cn('flex items-center pl-1 pr-8', !isMobile && 'sm:pr-1')}>
              {/* The mobile dialog is edge-to-edge, so it passes under the native
                  window buttons; reserve their area with the shared spacer. */}
              {isMobile && <TrafficLights />}
              <div className="min-w-0 px-1 flex-1">
                <h2 className="text-lg font-semibold text-foreground truncate">{title}</h2>
                {subtitle && <p className="text-xs text-muted-foreground truncate mt-0.5">{subtitle}</p>}
              </div>
            </div>
            <Input
              type="text"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setSelectedKey(null)
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder={searchPlaceholder ?? 'Search settings...'}
              aria-label={searchPlaceholder ?? `Search ${title}`}
              startAddon={<Icon icon={Search01Icon} size="md" />}
              endAddon={
                query.length > 0 ? (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setQuery('')
                      setSelectedKey(null)
                    }}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <Icon icon={Cancel01Icon} size="md" />
                  </button>
                ) : undefined
              }
            />
          </div>
          {searching ? (
            <nav
              aria-label={`${title} search results`}
              className={cn(
                'flex min-h-0 flex-col gap-1 scrollbar-none overflow-y-auto overscroll-contain px-2 pb-2',
                isMobile ? 'max-h-[38vh]' : 'flex-1',
              )}
            >
              {groups.length === 0 ? (
                <p className="px-2 py-4 text-center text-xs text-muted-foreground">
                  No settings match “{trimmedQuery}”.
                </p>
              ) : (
                groups.map((group) => (
                  <div key={group.tab} className="flex flex-col gap-0.5">
                    <button
                      type="button"
                      onClick={() => openTab(group.tab)}
                      aria-label={`Open ${group.label}`}
                      className="flex items-center gap-1.5 rounded-md px-2 pt-2 pb-1 text-left text-[10px] font-medium uppercase tracking-wider text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
                    >
                      {group.icon && <Icon icon={group.icon} size="sm" className="shrink-0" aria-hidden="true" />}
                      <span className="truncate">{group.label}</span>
                      <span className="ml-auto text-[10px] font-normal tabular-nums">{group.items.length}</span>
                    </button>
                    {group.items.map(({ item, ranges }) => {
                      const isActive = item.id === activeKey
                      const reportKey = item.id
                      return (
                        <button
                          key={reportKey}
                          ref={isActive ? activeResultRef : undefined}
                          type="button"
                          aria-current={isActive ? 'true' : undefined}
                          onMouseEnter={() => setSelectedKey(item.id)}
                          onClick={() => openResult(item)}
                          className={cn(
                            'w-full rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer',
                            isActive ? 'bg-foreground/5' : 'hover:bg-foreground/5',
                          )}
                        >
                          <span className="block truncate text-sm text-muted-foreground">
                            <HighlightedText text={item.title} ranges={ranges.title} />
                          </span>
                          {item.description && (
                            <span className="mt-0.5 line-clamp-2 block text-[11px] leading-snug text-muted-foreground/80">
                              <HighlightedText text={item.description} ranges={ranges.description} />
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                ))
              )}
            </nav>
          ) : (
            <nav
              ref={sectionNavRef}
              aria-label={`${title} sections`}
              className={cn(
                'flex min-h-0 gap-1 scrollbar-none',
                isMobile ? 'flex-row overflow-x-auto overscroll-x-contain p-1 touch-pan-x' : 'flex-1 flex-col overflow-y-auto px-2 space-y-1',
              )}
            >
              {navItems.map((item, index) => {
                const previousSection = index > 0 ? navItems[index - 1].section : undefined
                const showSection = item.section && item.section !== previousSection
                return (
                  <Fragment key={item.value}>
                    {showSection && (
                      <div className={cn(
                        'px-3 pt-3 pb-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground',
                        isMobile && 'hidden',
                      )}>
                        {item.section}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => onTabChange(item.value)}
                      aria-current={activeTab === item.value ? 'page' : undefined}
                      className={cn(
                        'shrink-0 whitespace-nowrap rounded-lg p-2.5 text-left text-sm transition-colors cursor-pointer',
                        item.icon && 'flex items-center gap-2',
                        activeTab === item.value
                          ? 'text-foreground font-medium bg-foreground/5'
                          : 'text-muted-foreground hover:text-foreground hover:bg-foreground/5',
                      )}
                    >
                      {item.icon && <Icon icon={item.icon} size="lg" className="shrink-0" aria-hidden="true" />}
                      {item.label}
                    </button>
                  </Fragment>
                )
              })}
            </nav>
          )}
        </div>
        <div ref={contentRef} className="min-h-0 flex-1 overflow-auto scrollbar-none">
          {loading ? (
            <div className="flex items-center justify-center h-full"><LoadingIndicator size="lg" /></div>
          ) : children}
        </div>
      </DialogContent>
    </Dialog>
  )
}
