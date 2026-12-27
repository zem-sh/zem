/**
 * Pane mode indicators for the host's status bar.
 *
 * Panes with modal input (vim-style row navigation, terminal scrollback vim
 * mode) publish their current mode so the host can show it in the pane's
 * status bar. Passing `null` clears it.
 */

export type PaneSelectMode = 'NORMAL' | 'VISUAL' | 'VISUAL_LINE'
export type PaneTerminalMode = 'INSERT' | PaneSelectMode

interface ModeBridges {
  __zemSetSelectMode?: (paneId: number, mode: PaneSelectMode | null) => void
  __zemSetTerminalMode?: (paneId: number, mode: PaneTerminalMode | null) => void
}

function modeBridges(): ModeBridges | undefined {
  return typeof window === 'undefined'
    ? undefined
    : (window as unknown as ModeBridges)
}

/** Publish a pane's select mode to the host status bar (`null` clears it). */
export function setPaneSelectMode(paneId: number, mode: PaneSelectMode | null): void {
  modeBridges()?.__zemSetSelectMode?.(paneId, mode)
}

/** Publish a terminal pane's insert/vim mode to the host status bar. */
export function setPaneTerminalMode(paneId: number, mode: PaneTerminalMode | null): void {
  modeBridges()?.__zemSetTerminalMode?.(paneId, mode)
}
