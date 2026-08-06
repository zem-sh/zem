import { create } from 'zustand'

/**
 * Zen mode hides every chrome surface (sidebar, tab bar, status bar) so the
 * focused pane fills the window. On entry we snapshot the previous sidebar
 * visibility so exit restores whatever the user had. The tab bar and status
 * bar are always visible outside zen mode, so they just stop rendering while
 * zen is on — no snapshot needed for them.
 */
interface ZenState {
  enabled: boolean
  previousSidebarOpen: boolean | null
  /** Snapshot the sidebar's current open state and enable zen. */
  enable: (sidebarOpen: boolean) => void
  /** Disable zen and return the sidebar state to restore. */
  disable: () => boolean | null
  /** Toggle, returning the sidebar state to restore on exit (or null if already off). */
  toggle: (sidebarOpen: boolean) => boolean | null
}

export const useZenStore = create<ZenState>((set, get) => ({
  enabled: false,
  previousSidebarOpen: null,

  enable: (sidebarOpen) => {
    if (get().enabled) return
    set({ enabled: true, previousSidebarOpen: sidebarOpen })
  },

  disable: () => {
    if (!get().enabled) return null
    const { previousSidebarOpen } = get()
    set({ enabled: false, previousSidebarOpen: null })
    return previousSidebarOpen
  },

  toggle: (sidebarOpen) => {
    if (get().enabled) {
      return get().disable()
    }
    get().enable(sidebarOpen)
    return null
  },
}))
