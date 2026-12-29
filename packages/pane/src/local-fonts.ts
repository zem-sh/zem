import { useSyncExternalStore } from 'react'

export type LocalFontAccess = 'host' | 'none'

export interface LocalFontsState {
  /** Installed font family names, provided by the host app. */
  families: string[]
  /** Where font bytes come from: the app host (`/host/fonts`), or nowhere. */
  access: LocalFontAccess
}

let state: LocalFontsState = { families: [], access: 'none' }
const listeners = new Set<() => void>()

/** Publish the host app's local-font catalog to every pane. */
export function setLocalFonts(next: LocalFontsState): void {
  state = { families: next.families, access: next.access }
  for (const listener of Array.from(listeners)) listener()
}

export function getLocalFonts(): LocalFontsState {
  return state
}

export function subscribeLocalFonts(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** React binding for panes that expose local fonts in their settings. */
export function useLocalFonts(): LocalFontsState {
  return useSyncExternalStore(subscribeLocalFonts, getLocalFonts, getLocalFonts)
}

function normalizeFontName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '')
}

/** Host route resolving a matcher list to font bytes. */
export function localFontResolveUrl(matchers: string[]): string {
  const query = matchers.map((matcher) => `matcher=${encodeURIComponent(matcher)}`).join('&')
  return `/host/fonts/resolve?${query}`
}

/**
 * Whether the provided local families include one matching any matcher.
 * `null` means the host has not provided its font list, so the caller should
 * not filter (e.g. it can still resolve through the browser's Local Font
 * Access API).
 */
export function hasLocalFontMatching(matchers: string[]): boolean | null {
  if (state.access !== 'host') return null
  const families = state.families.map(normalizeFontName).filter(Boolean)
  const wanted = matchers.map(normalizeFontName).filter(Boolean)
  if (wanted.length === 0) return false
  return wanted.some((matcher) => families.some((family) => family.includes(matcher)))
}

/** CSS font-family stack for a local family, with a monospace fallback. */
export function localFontCssFamily(family: string): string {
  const escaped = family.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  return `"${escaped}", ui-monospace, SFMono-Regular, Menlo, monospace`
}
