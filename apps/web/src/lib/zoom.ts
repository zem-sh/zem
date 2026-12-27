import { useSyncExternalStore } from 'react'
import { getConfig, updateConfig, syncRegisteredPaneConfigs, writePaneSetting } from './config'

export const ZOOM_MIN = 0.5
export const ZOOM_MAX = 2
export const ZOOM_STEP = 0.1

let currentZoom = 1
const zoomListeners = new Set<() => void>()

/** Snap to the zoom grid and keep it inside the supported range. */
export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 1
  const snapped = Math.round(value / ZOOM_STEP) * ZOOM_STEP
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number(snapped.toFixed(2))))
}

/**
 * Set the scale the app renders at. `--app-zoom` drives the CSS `zoom` on the
 * root element (which also sizes the root so the viewport stays full) and lets
 * fixed/oversized surfaces divide viewport units back down.
 */
export function applyZoom(zoom: number): void {
  const next = clampZoom(zoom)
  if (next === currentZoom) return
  currentZoom = next
  document.documentElement.style.setProperty('--app-zoom', String(next))
  for (const listener of zoomListeners) listener()
}

/** Reactive zoom level for controls that live in React (e.g. Settings). */
export function useZoom(): number {
  return useSyncExternalStore(
    (listener) => {
      zoomListeners.add(listener)
      return () => zoomListeners.delete(listener)
    },
    () => currentZoom,
    () => currentZoom,
  )
}

/** Persisted zoom level. */
export function getZoom(): number {
  return clampZoom(getConfig().general.zoom)
}

export function setZoom(zoom: number): number {
  const next = clampZoom(zoom)
  updateConfig('general', 'zoom', next)
  applyZoom(next)
  // Pane renderers derive their own metrics from config (the terminal scales
  // its font with the app), so republish it now that zoom changed.
  syncRegisteredPaneConfigs()
  return next
}

export function zoomBy(delta: number): number {
  return setZoom(getZoom() + delta)
}

/**
 * Pane-facing config writer. Panes receive terminal font sizes scaled by the
 * app zoom (see config-sync), so a settings change while zoomed reports the
 * effective size. Undo the scale here: the stored config keeps the unzoomed
 * base size.
 */
export function updatePaneConfig(section: string, key: string, value: unknown): void {
  if (section === 'terminal' && key === 'font_size' && typeof value === 'number') {
    updateConfig(section, key, value / getZoom())
    return
  }
  updateConfig(section, key, value)
}

/**
 * Pane-facing writer for `pane_settings`. Mirrors `updatePaneConfig`'s zoom
 * handling: terminal font sizes are pushed to panes scaled by the app zoom
 * (see config-sync), so store the unzoomed base size.
 */
export function savePaneSetting(kind: string, key: string, value: unknown): void {
  if (kind === 'terminal' && key === 'font_size' && typeof value === 'number') {
    writePaneSetting(kind, key, value / getZoom())
    return
  }
  writePaneSetting(kind, key, value)
}
