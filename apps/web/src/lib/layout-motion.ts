// ─── Layout motion: Defi-style spring physics ────────────────────────────────
//
// Ported from Defi's animation model:
// - Layout transforms use a critically damped spring (damping ratio >= 1) so
//   sibling gaps never breathe during resize, move, or stack.
// - Scroll/navigation uses the configured damping ratio (default 0.9), so it
//   can arrive sooner with at most a slight overshoot.
// - Retargeting mid-flight keeps the current position and velocity.
//
// Tiles animate with a FLIP transform instead of transitioning layout
// properties. Their final box is laid out once, and the visual spring runs on
// the compositor through `--tile-anim-*` variables.

import { PANE_LAYOUT_SETTLED_EVENT } from '@zem-sh/pane'

export const DEFAULT_LAYOUT_ANIMATION_STIFFNESS = 800
export const DEFAULT_LAYOUT_ANIMATION_DAMPING_RATIO = 0.9
export const MIN_LAYOUT_ANIMATION_STIFFNESS = 100
export const MAX_LAYOUT_ANIMATION_STIFFNESS = 2000
export const MIN_LAYOUT_ANIMATION_DAMPING_RATIO = 0.5
export const MAX_LAYOUT_ANIMATION_DAMPING_RATIO = 1

export function clampLayoutAnimationStiffness(
  value: unknown,
  fallback = DEFAULT_LAYOUT_ANIMATION_STIFFNESS,
): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(MAX_LAYOUT_ANIMATION_STIFFNESS, Math.max(MIN_LAYOUT_ANIMATION_STIFFNESS, Math.round(n)))
}

export function clampLayoutAnimationDampingRatio(
  value: unknown,
  fallback = DEFAULT_LAYOUT_ANIMATION_DAMPING_RATIO,
): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.round(
    Math.min(MAX_LAYOUT_ANIMATION_DAMPING_RATIO, Math.max(MIN_LAYOUT_ANIMATION_DAMPING_RATIO, n)) * 100,
  ) / 100
}

export interface LayoutMotionOptions {
  enabled: boolean
  stiffness: number
  dampingRatio: number
}

interface SpringConfig {
  stiffness: number
  dampingRatio: number
}

function springConfig(options: LayoutMotionOptions, critical = false): SpringConfig {
  const stiffness = clampLayoutAnimationStiffness(options.stiffness)
  const dampingRatio = clampLayoutAnimationDampingRatio(options.dampingRatio)
  return {
    stiffness,
    dampingRatio: critical ? Math.max(1, dampingRatio) : dampingRatio,
  }
}

function shouldAnimate(enabled: boolean): boolean {
  if (!enabled || typeof window === 'undefined') return false
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches !== true
}

/** Fraction of the travel still ahead `t` seconds after launch. Mirrors Defi. */
export function springRemaining(config: SpringConfig, t: number, velocity = 0): number {
  const omega = Math.sqrt(config.stiffness)
  const { dampingRatio: z } = config
  const decay = Math.exp(-z * omega * t)
  if (z < 1) {
    const damped = omega * Math.sqrt(1 - z * z)
    return decay * (
      Math.cos(damped * t)
      + ((z * omega - velocity) / damped) * Math.sin(damped * t)
    )
  }
  return (1 + (omega - velocity) * t) * decay
}

/** Rate of progress (fraction of travel per second) after launch. Mirrors Defi. */
export function springRate(config: SpringConfig, t: number, velocity = 0): number {
  const omega = Math.sqrt(config.stiffness)
  const { dampingRatio: z } = config
  const decay = Math.exp(-z * omega * t)
  if (z < 1) {
    const damped = omega * Math.sqrt(1 - z * z)
    const sine = (
      z * omega * (z * omega - velocity) / damped + damped
    ) * Math.sin(damped * t)
    return decay * (velocity * Math.cos(damped * t) + sine)
  }
  return decay * (velocity + omega * (omega - velocity) * t)
}

const MAX_NORMALIZED_VELOCITY = 20

function normalizedVelocity(velocityUnits: number, travel: number): number {
  if (Math.abs(travel) < 0.01) return 0
  return Math.max(-MAX_NORMALIZED_VELOCITY, Math.min(MAX_NORMALIZED_VELOCITY, velocityUnits / travel))
}

// ─── Tile FLIP spring ─────────────────────────────────────────────────────────

export interface LayoutRect {
  x: number
  y: number
  w: number
  h: number
}

type RectKey = keyof LayoutRect

interface RectChannel {
  from: number
  to: number
  velocity: number
}

interface TileAnimation {
  el: HTMLElement
  target: LayoutRect
  channels: Record<RectKey, RectChannel>
  config: SpringConfig
  start: number
  current: LayoutRect
}

const RECT_KEYS: RectKey[] = ['x', 'y', 'w', 'h']
const TILE_ANIM_PROPS = [
  '--tile-anim-x',
  '--tile-anim-y',
  '--tile-anim-sx',
  '--tile-anim-sy',
] as const

const tileAnimations = new Map<HTMLElement, TileAnimation>()
const lastTileRects = new WeakMap<HTMLElement, LayoutRect>()
let tileFrame = 0

function sameRect(a: LayoutRect, b: LayoutRect): boolean {
  return Math.abs(a.x - b.x) < 0.1
    && Math.abs(a.y - b.y) < 0.1
    && Math.abs(a.w - b.w) < 0.1
    && Math.abs(a.h - b.h) < 0.1
}

function sampleTile(state: TileAnimation, now: number): { rect: LayoutRect; velocity: LayoutRect } {
  const elapsed = Math.max(0, (now - state.start) / 1000)
  const rect = { x: 0, y: 0, w: 0, h: 0 }
  const velocity = { x: 0, y: 0, w: 0, h: 0 }
  for (const key of RECT_KEYS) {
    const ch = state.channels[key]
    const travel = ch.to - ch.from
    rect[key] = ch.to - travel * springRemaining(state.config, elapsed, ch.velocity)
    velocity[key] = travel * springRate(state.config, elapsed, ch.velocity)
  }
  return { rect, velocity }
}

function applyTileTransform(state: TileAnimation, current: LayoutRect) {
  const { el, target } = state
  const dx = current.x - target.x
  const dy = current.y - target.y
  const sx = target.w > 0 ? current.w / target.w : 1
  const sy = target.h > 0 ? current.h / target.h : 1
  el.style.setProperty('--tile-anim-x', `${dx.toFixed(3)}px`)
  el.style.setProperty('--tile-anim-y', `${dy.toFixed(3)}px`)
  el.style.setProperty('--tile-anim-sx', sx.toFixed(5))
  el.style.setProperty('--tile-anim-sy', sy.toFixed(5))
}

function removeTileAnimationProps(el: HTMLElement): boolean {
  const wasAnimating = el.hasAttribute('data-layout-animating')
  for (const prop of TILE_ANIM_PROPS) el.style.removeProperty(prop)
  el.removeAttribute('data-layout-animating')
  return wasAnimating
}

/**
 * A pane measures itself from its own box, and while a spring is in flight that
 * box is still the old one under a `scale()`. Nothing re-fires a
 * `ResizeObserver` when the transform goes away, so tell the panes in the tile
 * that its box is final now. `onPaneLayoutSettled` in `@zem-sh/pane` is the
 * pane-side half.
 */
function notifyTileSettled(el: HTMLElement) {
  window.dispatchEvent(new CustomEvent(PANE_LAYOUT_SETTLED_EVENT, { detail: { tile: el } }))
}

export function clearTileLayoutAnimation(el: HTMLElement) {
  tileAnimations.delete(el)
  lastTileRects.delete(el)
  removeTileAnimationProps(el)
}

function scheduleTileFrame() {
  if (!tileFrame) tileFrame = requestAnimationFrame(tickTileAnimations)
}

function tickTileAnimations(now: number) {
  tileFrame = 0
  for (const [el, state] of tileAnimations) {
    if (!el.isConnected) {
      tileAnimations.delete(el)
      continue
    }
    const elapsed = Math.max(0, (now - state.start) / 1000)
    const current = { x: 0, y: 0, w: 0, h: 0 }
    let maxRemaining = 0
    for (const key of RECT_KEYS) {
      const ch = state.channels[key]
      const travel = ch.to - ch.from
      const remaining = travel * springRemaining(state.config, elapsed, ch.velocity)
      current[key] = ch.to - remaining
      maxRemaining = Math.max(maxRemaining, Math.abs(remaining))
    }
    state.current = current
    if (maxRemaining < 0.5) {
      tileAnimations.delete(el)
      if (removeTileAnimationProps(el)) notifyTileSettled(el)
      continue
    }
    applyTileTransform(state, current)
  }
  if (tileAnimations.size > 0) scheduleTileFrame()
}

export function readLayoutRect(el: HTMLElement): LayoutRect {
  return {
    x: el.offsetLeft,
    y: el.offsetTop,
    w: el.offsetWidth,
    h: el.offsetHeight,
  }
}

/** Snap the tile to its current layout box and cancel any spring on it. */
export function syncTileLayoutRect(el: HTMLElement, rect: LayoutRect) {
  tileAnimations.delete(el)
  if (removeTileAnimationProps(el)) notifyTileSettled(el)
  if (rect.w > 0 && rect.h > 0) lastTileRects.set(el, rect)
  else lastTileRects.delete(el)
}

export function animateTileLayoutRect(
  el: HTMLElement,
  target: LayoutRect,
  options: LayoutMotionOptions,
  coordinateShiftX = 0,
) {
  if (!shouldAnimate(options.enabled) || target.w <= 0 || target.h <= 0) {
    syncTileLayoutRect(el, target)
    return
  }
  const previousTarget = lastTileRects.get(el)
  lastTileRects.set(el, target)
  const active = tileAnimations.get(el)

  // First visible render, or a tab that just became visible: establish the
  // baseline without animating from a zero-sized hidden box.
  if (!previousTarget || previousTarget.w <= 0 || previousTarget.h <= 0) {
    syncTileLayoutRect(el, target)
    return
  }
  if (active && coordinateShiftX === 0 && sameRect(active.target, target)) return

  const now = performance.now()
  let current = previousTarget
  let velocity = { x: 0, y: 0, w: 0, h: 0 }
  if (active) {
    const sampled = sampleTile(active, now)
    current = sampled.rect
    velocity = sampled.velocity
  }
  if (coordinateShiftX !== 0) {
    // Crossing between a scrolling docked tile and a viewport-fixed float or
    // pinned column changes the transform basis. Express the current visual
    // rect in the new basis before launching the spring.
    current = { ...current, x: current.x + coordinateShiftX }
  }
  if (!active && sameRect(current, target)) return

  const config = springConfig(options, true)
  const channels = {} as Record<RectKey, RectChannel>
  let hasMotion = false
  for (const key of RECT_KEYS) {
    const from = current[key]
    const to = target[key]
    const travel = to - from
    if (Math.abs(travel) < 0.35) {
      channels[key] = { from: to, to, velocity: 0 }
    } else {
      channels[key] = {
        from,
        to,
        velocity: normalizedVelocity(velocity[key], travel),
      }
      hasMotion = true
    }
  }
  if (!hasMotion) {
    tileAnimations.delete(el)
    if (removeTileAnimationProps(el)) notifyTileSettled(el)
    return
  }

  const state: TileAnimation = {
    el,
    target,
    channels,
    config,
    start: now,
    current,
  }
  tileAnimations.set(el, state)
  el.setAttribute('data-layout-animating', '')
  applyTileTransform(state, current)
  scheduleTileFrame()
}

// ─── Horizontal strip scroll spring ──────────────────────────────────────────

interface ScrollAnimation {
  el: HTMLElement
  from: number
  to: number
  velocity: number
  start: number
  config: SpringConfig
  applied: number
}

const scrollAnimations = new Map<HTMLElement, ScrollAnimation>()
let scrollFrame = 0

function maxScrollLeft(el: HTMLElement): number {
  return Math.max(0, el.scrollWidth - el.clientWidth)
}

function cancelScrollAnimationState(el: HTMLElement) {
  scrollAnimations.delete(el)
}

export function cancelScrollAnimation(el: HTMLElement) {
  cancelScrollAnimationState(el)
}

function scheduleScrollFrame() {
  if (!scrollFrame) scrollFrame = requestAnimationFrame(tickScrollAnimations)
}

function tickScrollAnimations(now: number) {
  scrollFrame = 0
  for (const [el, state] of scrollAnimations) {
    if (!el.isConnected) {
      scrollAnimations.delete(el)
      continue
    }
    // A wheel/trackpad/scrollbar move takes over from a programmatic spring.
    if (Math.abs(el.scrollLeft - state.applied) > 1.5) {
      scrollAnimations.delete(el)
      continue
    }
    const elapsed = Math.max(0, (now - state.start) / 1000)
    const travel = state.to - state.from
    const remaining = travel * springRemaining(state.config, elapsed, state.velocity)
    const value = Math.min(
      maxScrollLeft(el),
      Math.max(0, state.to - remaining),
    )
    state.applied = value
    el.scrollLeft = value
    if (Math.abs(remaining) < 0.5) {
      scrollAnimations.delete(el)
      const final = Math.min(maxScrollLeft(el), Math.max(0, state.to))
      state.applied = final
      el.scrollLeft = final
    }
  }
  if (scrollAnimations.size > 0) scheduleScrollFrame()
}

/** Spring a strip to a new horizontal offset, preserving motion on retarget. */
export function animateScrollLeft(el: HTMLElement, target: number, options: LayoutMotionOptions) {
  const clampedTarget = Math.min(maxScrollLeft(el), Math.max(0, target))
  if (!shouldAnimate(options.enabled) || Math.abs(clampedTarget - el.scrollLeft) < 0.5) {
    cancelScrollAnimationState(el)
    el.scrollLeft = clampedTarget
    return
  }

  const now = performance.now()
  const active = scrollAnimations.get(el)
  let current = el.scrollLeft
  let velocityUnits = 0
  if (active && Math.abs(el.scrollLeft - active.applied) <= 1.5) {
    const elapsed = Math.max(0, (now - active.start) / 1000)
    const travel = active.to - active.from
    current = active.to - travel * springRemaining(active.config, elapsed, active.velocity)
    velocityUnits = travel * springRate(active.config, elapsed, active.velocity)
  }
  const travel = clampedTarget - current
  if (Math.abs(travel) < 0.5) {
    cancelScrollAnimationState(el)
    el.scrollLeft = clampedTarget
    return
  }

  const state: ScrollAnimation = {
    el,
    from: current,
    to: clampedTarget,
    velocity: normalizedVelocity(velocityUnits, travel),
    start: now,
    config: springConfig(options, false),
    applied: el.scrollLeft,
  }
  scrollAnimations.set(el, state)
  scheduleScrollFrame()
}
