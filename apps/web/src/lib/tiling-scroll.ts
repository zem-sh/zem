import { useSettingsStore } from '@/store/settings-store'
import { animateScrollLeft, cancelScrollAnimation } from './layout-motion'

export type CenterFocusedColumn = 'never' | 'always' | 'on-overflow'

type RevealMemory = {
  tabId: number | null
  columnId: number | null
}

const lastReveal: RevealMemory = { tabId: null, columnId: null }
let stickyCenterColumnId: number | null = null
let stickyVisibleGroup = false

export function rememberCenteredColumn(columnId: number | null) {
  stickyCenterColumnId = columnId
  stickyVisibleGroup = false
}

export function rememberCenteredVisibleGroup() {
  stickyCenterColumnId = null
  stickyVisibleGroup = true
}

export function clearCenteredColumn() {
  stickyCenterColumnId = null
  stickyVisibleGroup = false
}

function pinInsetsPx(scroller: HTMLElement) {
  const left = Number(scroller.dataset.pinInsetLeft || 0) * scroller.clientWidth
  const right = Number(scroller.dataset.pinInsetRight || 0) * scroller.clientWidth
  return { left, right, width: Math.max(0, scroller.clientWidth - left - right) }
}

/**
 * Focused-column viewport in scroller coordinates. Outer gaps stay around a
 * revealed pane; free scrolling can still carry columns through those gaps.
 */
export function tilingVisibleBounds(scroller: HTMLElement) {
  const pins = pinInsetsPx(scroller)
  return { left: pins.left, right: scroller.clientWidth - pins.right, width: pins.width }
}

function offsetWithin(el: HTMLElement, ancestor: HTMLElement | null) {
  let x = 0
  let node: HTMLElement | null = el
  while (node && node !== ancestor) {
    x += node.offsetLeft
    node = node.offsetParent as HTMLElement | null
  }
  return x
}

function columnBox(tile: HTMLElement, scroller: HTMLElement) {
  const tab = scroller.closest<HTMLElement>('[data-tab-id]')
  // Tiles are positioned in the tab, while the scroller is inset by the outer
  // gaps so column widths stay shares of the usable strip. Subtract that inset
  // so reveal math stays in the strip's own space. Use the pane frame, not the
  // padded tile: the inner gap sits on the tile's right edge and would
  // otherwise look like the outer right gap.
  const tileLeft = offsetWithin(tile, tab) - offsetWithin(scroller, tab) - scroller.scrollLeft
  const frame = tile.firstElementChild as HTMLElement | null
  const padLeft = frame ? parseFloat(frame.style.paddingLeft) || 0 : 0
  const padRight = frame ? parseFloat(frame.style.paddingRight) || 0 : 0
  const left = tileLeft + padLeft
  const width = Math.max(0, tile.offsetWidth - padLeft - padRight)
  return { left, right: left + width, width }
}

function clampScroll(scroller: HTMLElement, next: number) {
  const max = Math.max(0, scroller.scrollWidth - scroller.clientWidth)
  return Math.min(max, Math.max(0, next))
}

function centerScroll(scroller: HTMLElement, tile: HTMLElement) {
  const box = columnBox(tile, scroller)
  const view = tilingVisibleBounds(scroller)
  if (box.width >= view.width) {
    return clampScroll(scroller, scroller.scrollLeft + box.left - view.left)
  }
  const targetLeft = view.left + (view.width - box.width) / 2
  return clampScroll(scroller, scroller.scrollLeft + box.left - targetLeft)
}

function revealScroll(scroller: HTMLElement, tile: HTMLElement) {
  const box = columnBox(tile, scroller)
  const view = tilingVisibleBounds(scroller)
  let next = scroller.scrollLeft
  if (box.width > view.width) {
    if (box.left > view.left) next += box.left - view.left
    else if (box.right < view.right) next += box.right - view.right
    return clampScroll(scroller, next)
  }
  if (box.left < view.left) next += box.left - view.left
  else if (box.right > view.right) next += box.right - view.right
  return clampScroll(scroller, next)
}

function spanFits(
  scroller: HTMLElement,
  from: HTMLElement,
  to: HTMLElement,
) {
  const view = tilingVisibleBounds(scroller)
  const tab = scroller.closest<HTMLElement>('[data-tab-id]')
  const origin = offsetWithin(scroller, tab)
  const a = Math.min(offsetWithin(from, tab), offsetWithin(to, tab)) - origin
  const b = Math.max(offsetWithin(from, tab) + from.offsetWidth, offsetWithin(to, tab) + to.offsetWidth) - origin
  return b - a <= view.width + 0.5
}

function fullyVisible(tile: HTMLElement, scroller: HTMLElement) {
  const box = columnBox(tile, scroller)
  const view = tilingVisibleBounds(scroller)
  return box.left >= view.left - 0.5 && box.right <= view.right + 0.5
}

function scrollerFor(tile: HTMLElement) {
  return tile.closest<HTMLElement>('[data-tab-id]')
    ?.querySelector<HTMLElement>('[data-tiling-scroll-container]') ?? null
}

/**
 * Scroll the tiling strip so the focused column lands according to the
 * centering setting. Pinned tiles stay put and never move the strip.
 */
export function revealFocusedColumn(
  tile: HTMLElement,
  animate: boolean,
  opts?: { forceCenter?: boolean; columnCount?: number },
) {
  if (tile.dataset.floatPaneId || tile.dataset.pinned) return
  const scroller = scrollerFor(tile)
  if (!scroller) {
    tile.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: animate ? 'smooth' : 'instant' })
    return
  }

  const settings = useSettingsStore.getState()
  const tabId = Number(tile.closest<HTMLElement>('[data-tab-id]')?.dataset.tabId ?? '')
  const columnId = Number(tile.dataset.columnId ?? '')
  const columnCount = opts?.columnCount ?? new Set(
    [...(tile.closest<HTMLElement>('[data-tab-id]')
      ?.querySelectorAll<HTMLElement>('[data-column-id]:not([data-float-pane-id])') ?? [])]
      .map(el => el.dataset.columnId),
  ).size

  const previousColumnId = lastReveal.tabId === tabId ? lastReveal.columnId : null
  lastReveal.tabId = Number.isFinite(tabId) ? tabId : null
  lastReveal.columnId = Number.isFinite(columnId) ? columnId : null

  if (stickyCenterColumnId != null && stickyCenterColumnId !== columnId) {
    stickyCenterColumnId = null
  }
  if (stickyVisibleGroup && !fullyVisible(tile, scroller)) {
    stickyVisibleGroup = false
  }

  let next = scroller.scrollLeft
  const centerLone = settings.alwaysCenterSingleColumn && columnCount === 1
  const sticky = stickyCenterColumnId === columnId || opts?.forceCenter
  if (sticky || centerLone || settings.centerFocusedColumn === 'always') {
    next = centerScroll(scroller, tile)
  } else if (stickyVisibleGroup && fullyVisible(tile, scroller)) {
    next = scroller.scrollLeft
  } else if (settings.centerFocusedColumn === 'on-overflow' && previousColumnId && previousColumnId !== columnId) {
    const previous = scroller.closest<HTMLElement>('[data-tab-id]')
      ?.querySelector<HTMLElement>(`[data-column-id="${previousColumnId}"]:not([data-float-pane-id])`)
    if (previous && !spanFits(scroller, previous, tile)) next = centerScroll(scroller, tile)
    else if (!fullyVisible(tile, scroller)) next = revealScroll(scroller, tile)
  } else if (!fullyVisible(tile, scroller)) {
    next = revealScroll(scroller, tile)
  }

  if (Math.abs(next - scroller.scrollLeft) < 0.5) return
  animateScrollLeft(scroller, next, {
    enabled: animate,
    stiffness: settings.layoutAnimationStiffness,
    dampingRatio: settings.layoutAnimationDampingRatio,
  })
}

/** Keep a column in view after a width change, honouring sticky centering. */
export function keepColumnVisible(tile: HTMLElement, animate: boolean) {
  revealFocusedColumn(tile, animate)
}

/**
 * Center the columns that are fully in view, as a group. Does nothing when
 * the focused column is already centered by the current mode.
 */
export function centerVisibleColumns(scroller: HTMLElement, animate: boolean) {
  const settings = useSettingsStore.getState()
  if (settings.centerFocusedColumn === 'always') return
  const tiles = [...scroller.closest<HTMLElement>('[data-tab-id]')
    ?.querySelectorAll<HTMLElement>('[data-pane-tile-id]:not([data-float-pane-id]):not([data-pinned]):not([data-tab-hidden])') ?? []]
  const visible = tiles.filter(tile => fullyVisible(tile, scroller))
  if (visible.length === 0) return
  if (settings.alwaysCenterSingleColumn && tiles.length === 1) return
  const view = tilingVisibleBounds(scroller)
  const tab = scroller.closest<HTMLElement>('[data-tab-id]')
  const origin = offsetWithin(scroller, tab)
  const left = Math.min(...visible.map(tile => offsetWithin(tile, tab) - origin))
  const right = Math.max(...visible.map(tile => offsetWithin(tile, tab) - origin + tile.offsetWidth))
  const groupWidth = right - left
  if (groupWidth >= view.width - 0.5) return
  const targetLeft = view.left + (view.width - groupWidth) / 2
  const next = clampScroll(scroller, left - targetLeft)
  rememberCenteredVisibleGroup()
  if (Math.abs(next - scroller.scrollLeft) < 0.5) return
  animateScrollLeft(scroller, next, {
    enabled: animate,
    stiffness: settings.layoutAnimationStiffness,
    dampingRatio: settings.layoutAnimationDampingRatio,
  })
}

/** Turn a horizontal trackpad swipe, or Shift+wheel, into strip scrolling. */
export function scrollTilingStripOnWheel(scroller: HTMLElement, event: WheelEvent) {
  if (event.metaKey || event.ctrlKey) return false
  if (scroller.scrollWidth <= scroller.clientWidth + 0.5) return false
  const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY)
  const delta = horizontal ? event.deltaX : event.shiftKey ? event.deltaY : 0
  if (!delta) return false
  const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scroller.clientWidth : 1
  cancelScrollAnimation(scroller)
  scroller.scrollLeft += delta * scale
  event.preventDefault()
  return true
}
