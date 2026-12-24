import { create } from 'zustand'
import { updateConfig } from '@/lib/config'

export type LeaderHintMode = 'disabled' | 'compact' | 'full'

export const DEFAULT_SEQUENCE_TIMEOUT_MS = 750

interface SettingsState {
  settingsOpen: boolean
  leaderHintMode: LeaderHintMode
  /** Milliseconds a pending key sequence waits for the next key. `0` = no limit. */
  sequenceTimeoutMs: number
  settingsTab: string
  setSettingsOpen: (open: boolean) => void
  setSettingsTab: (tab: string) => void
  setLeaderHintMode: (mode: LeaderHintMode) => void
  setSequenceTimeoutMs: (ms: number) => void

  backgroundColor: string
  paneBackgroundColor: string
  activePaneOpacity: number
  inactivePaneOpacity: number
  activeBorderColor: string
  inactiveBorderColor: string
  layoutBackground: string
  transparentBackground: boolean
  transparentBackgroundAlpha: number

  setBackgroundColor: (v: string) => void
  setPaneBackgroundColor: (v: string) => void
  setActivePaneOpacity: (v: number) => void
  setInactivePaneOpacity: (v: number) => void
  setActiveBorderColor: (v: string) => void
  setInactiveBorderColor: (v: string) => void
  setLayoutBackground: (v: string) => void
  setTransparentBackground: (v: boolean) => void
  setTransparentBackgroundAlpha: (v: number) => void

  borderSize: number
  showPaneHeaders: boolean
  defaultPaneWidth: number
  minPaneWidth: number
  widthPresets: number[]
  singlePaneFullWidth: boolean
  layoutAnimations: boolean
  floatingDefaultWidth: number
  floatingDefaultHeight: number
  tabBarMode: 'normal' | 'floating'
  statusBarMode: 'normal' | 'floating'

  setBorderSize: (v: number) => void
  setShowPaneHeaders: (v: boolean) => void
  setDefaultPaneWidth: (v: number) => void
  setMinPaneWidth: (v: number) => void
  setWidthPresets: (v: number[]) => void
  setSinglePaneFullWidth: (v: boolean) => void
  setLayoutAnimations: (v: boolean) => void
  setFloatingDefaultWidth: (v: number) => void
  setFloatingDefaultHeight: (v: number) => void
  setTabBarMode: (mode: 'normal' | 'floating') => void
  toggleTabBarMode: () => void
  setStatusBarMode: (mode: 'normal' | 'floating') => void
  toggleStatusBarMode: () => void

  loaderVisible: boolean
  showLoader: () => void
  hideLoader: () => void
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settingsOpen: false,
  settingsTab: 'general',
  leaderHintMode: 'compact',
  sequenceTimeoutMs: DEFAULT_SEQUENCE_TIMEOUT_MS,
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setSettingsTab: (tab) => set({ settingsTab: tab }),
  setLeaderHintMode: (mode) => { updateConfig('general', 'leaderHintMode', mode); set({ leaderHintMode: mode }) },
  setSequenceTimeoutMs: (ms) => {
    const value = Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : DEFAULT_SEQUENCE_TIMEOUT_MS
    updateConfig('general', 'sequenceTimeoutMs', value)
    set({ sequenceTimeoutMs: value })
  },

  backgroundColor: '',
  paneBackgroundColor: '',
  activePaneOpacity: 100,
  inactivePaneOpacity: 60,
  activeBorderColor: '',
  inactiveBorderColor: '',
  layoutBackground: '',
  transparentBackground: false,
  transparentBackgroundAlpha: 0.5,

  setBackgroundColor: (v) => { updateConfig('appearance', 'sidebar_background_color', v); set({ backgroundColor: v }) },
  setPaneBackgroundColor: (v) => { updateConfig('appearance', 'pane_background_color', v); set({ paneBackgroundColor: v }) },
  setActivePaneOpacity: (v) => { updateConfig('appearance', 'active_pane_opacity', v); set({ activePaneOpacity: v }) },
  setInactivePaneOpacity: (v) => { updateConfig('appearance', 'inactive_pane_opacity', v); set({ inactivePaneOpacity: v }) },
  setActiveBorderColor: (v) => { updateConfig('appearance', 'active_border_color', v); set({ activeBorderColor: v }) },
  setInactiveBorderColor: (v) => { updateConfig('appearance', 'inactive_border_color', v); set({ inactiveBorderColor: v }) },
  setLayoutBackground: (v) => { updateConfig('appearance', 'background', v); set({ layoutBackground: v }) },
  setTransparentBackground: (v) => { updateConfig('appearance', 'transparent_background', v); set({ transparentBackground: v }) },
  setTransparentBackgroundAlpha: (v) => {
    const value = Math.max(0.05, Math.min(1, v))
    updateConfig('appearance', 'transparent_background_alpha', value)
    set({ transparentBackgroundAlpha: value })
  },

  borderSize: 1,
  showPaneHeaders: true,
  defaultPaneWidth: 0.5,
  minPaneWidth: 0.2,
  widthPresets: [0.33, 0.5, 0.66],
  singlePaneFullWidth: false,
  layoutAnimations: true,
  floatingDefaultWidth: 0.46,
  floatingDefaultHeight: 0.52,
  tabBarMode: 'normal',
  statusBarMode: 'normal',

  setBorderSize: (v) => { updateConfig('layout', 'border_size', v); set({ borderSize: v }) },
  setShowPaneHeaders: (v) => { updateConfig('layout', 'show_pane_headers', v); set({ showPaneHeaders: v }) },
  setDefaultPaneWidth: (v) => { updateConfig('layout', 'default_pane_width', v); set({ defaultPaneWidth: v }) },
  setMinPaneWidth: (v) => { updateConfig('layout', 'min_pane_width', v); set({ minPaneWidth: v }) },
  setWidthPresets: (v) => { updateConfig('layout', 'width_presets', v); set({ widthPresets: v }) },
  setSinglePaneFullWidth: (v) => { updateConfig('layout', 'single_pane_full_width', v); set({ singlePaneFullWidth: v }) },
  setLayoutAnimations: (v) => { updateConfig('layout', 'layout_animations', v); set({ layoutAnimations: v }) },
  setFloatingDefaultWidth: (v) => {
    const value = Math.max(0.1, Math.min(1, v))
    updateConfig('layout', 'floating_default_width', value)
    set({ floatingDefaultWidth: value })
  },
  setFloatingDefaultHeight: (v) => {
    const value = Math.max(0.1, Math.min(1, v))
    updateConfig('layout', 'floating_default_height', value)
    set({ floatingDefaultHeight: value })
  },
  setTabBarMode: (mode) => { updateConfig('layout', 'tab_bar_mode', mode); set({ tabBarMode: mode }) },
  toggleTabBarMode: () => get().setTabBarMode(get().tabBarMode === 'normal' ? 'floating' : 'normal'),
  setStatusBarMode: (mode) => { updateConfig('layout', 'status_bar_mode', mode); set({ statusBarMode: mode }) },
  toggleStatusBarMode: () => get().setStatusBarMode(get().statusBarMode === 'normal' ? 'floating' : 'normal'),

  loaderVisible: true,
  showLoader: () => set({ loaderVisible: true }),
  hideLoader: () => set({ loaderVisible: false }),
}))
