import { create } from 'zustand'
import { updateConfig } from '@/lib/config'

export type LeaderHintMode = 'disabled' | 'compact' | 'full'

interface SettingsState {
  settingsOpen: boolean
  leaderHintMode: LeaderHintMode
  settingsTab: string
  setSettingsOpen: (open: boolean) => void
  setSettingsTab: (tab: string) => void
  setLeaderHintMode: (mode: LeaderHintMode) => void

  backgroundColor: string
  backgroundTransparency: number
  paneBackgroundColor: string
  noiseAmount: number
  activePaneOpacity: number
  inactivePaneOpacity: number
  activeBorderColor: string
  inactiveBorderColor: string
  layoutBackground: string

  setBackgroundColor: (v: string) => void
  setBackgroundTransparency: (v: number) => void
  setPaneBackgroundColor: (v: string) => void
  setNoiseAmount: (v: number) => void
  setActivePaneOpacity: (v: number) => void
  setInactivePaneOpacity: (v: number) => void
  setActiveBorderColor: (v: string) => void
  setInactiveBorderColor: (v: string) => void
  setLayoutBackground: (v: string) => void

  borderSize: number
  showPaneHeaders: boolean
  defaultPaneWidth: number
  layoutAnimations: boolean
  tabBarMode: 'normal' | 'floating'
  statusBarMode: 'normal' | 'floating'

  setBorderSize: (v: number) => void
  setShowPaneHeaders: (v: boolean) => void
  setDefaultPaneWidth: (v: number) => void
  setLayoutAnimations: (v: boolean) => void
  setTabBarMode: (mode: 'normal' | 'floating') => void
  toggleTabBarMode: () => void
  setStatusBarMode: (mode: 'normal' | 'floating') => void
  toggleStatusBarMode: () => void

  loaderVisible: boolean
  showLoader: () => void
  hideLoader: () => void
}

export const useSettingsStore = create<SettingsState>((set) => ({
  settingsOpen: false,
  settingsTab: 'general',
  leaderHintMode: 'compact',
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setSettingsTab: (tab) => set({ settingsTab: tab }),
  setLeaderHintMode: (mode) => { updateConfig('general', 'leaderHintMode', mode); set({ leaderHintMode: mode }) },

  backgroundColor: '',
  backgroundTransparency: 100,
  paneBackgroundColor: '',
  noiseAmount: 0,
  activePaneOpacity: 100,
  inactivePaneOpacity: 60,
  activeBorderColor: '',
  inactiveBorderColor: '',
  layoutBackground: '',

  setBackgroundColor: (v) => { updateConfig('appearance', 'sidebar_background_color', v); set({ backgroundColor: v }) },
  setBackgroundTransparency: (v) => { updateConfig('appearance', 'sidebar_background_transparency', v); set({ backgroundTransparency: v }) },
  setPaneBackgroundColor: (v) => { updateConfig('appearance', 'pane_background_color', v); set({ paneBackgroundColor: v }) },
  setNoiseAmount: (v) => { updateConfig('appearance', 'noise_amount', v); set({ noiseAmount: v }) },
  setActivePaneOpacity: (v) => { updateConfig('appearance', 'active_pane_opacity', v); set({ activePaneOpacity: v }) },
  setInactivePaneOpacity: (v) => { updateConfig('appearance', 'inactive_pane_opacity', v); set({ inactivePaneOpacity: v }) },
  setActiveBorderColor: (v) => { updateConfig('appearance', 'active_border_color', v); set({ activeBorderColor: v }) },
  setInactiveBorderColor: (v) => { updateConfig('appearance', 'inactive_border_color', v); set({ inactiveBorderColor: v }) },
  setLayoutBackground: (v) => { updateConfig('appearance', 'background', v); set({ layoutBackground: v }) },

  borderSize: 1,
  showPaneHeaders: true,
  defaultPaneWidth: 0.5,
  layoutAnimations: true,
  tabBarMode: 'normal',
  statusBarMode: 'normal',

  setBorderSize: (v) => { updateConfig('layout', 'border_size', v); set({ borderSize: v }) },
  setShowPaneHeaders: (v) => { updateConfig('layout', 'show_pane_headers', v); set({ showPaneHeaders: v }) },
  setDefaultPaneWidth: (v) => { updateConfig('layout', 'default_pane_width', v); set({ defaultPaneWidth: v }) },
  setLayoutAnimations: (v) => { updateConfig('layout', 'layout_animations', v); set({ layoutAnimations: v }) },
  setTabBarMode: (mode) => set({ tabBarMode: mode }),
  toggleTabBarMode: () => set(s => ({ tabBarMode: s.tabBarMode === 'normal' ? 'floating' : 'normal' })),
  setStatusBarMode: (mode) => set({ statusBarMode: mode }),
  toggleStatusBarMode: () => set(s => ({ statusBarMode: s.statusBarMode === 'normal' ? 'floating' : 'normal' })),

  loaderVisible: true,
  showLoader: () => set({ loaderVisible: true }),
  hideLoader: () => set({ loaderVisible: false }),
}))
