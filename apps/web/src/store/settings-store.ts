import { create } from 'zustand'
import { updateConfig } from '@/lib/config'
import {
  clampLayoutAnimationDampingRatio,
  clampLayoutAnimationStiffness,
  DEFAULT_LAYOUT_ANIMATION_DAMPING_RATIO,
  DEFAULT_LAYOUT_ANIMATION_STIFFNESS,
} from '@/lib/layout-motion'

export type LeaderHintMode = 'disabled' | 'compact' | 'full'

/** Finite timeout restored when No Limit is turned off; fresh installs start at 0 (no limit). */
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
  activePaneOpacity: number
  inactivePaneOpacity: number
  activeBorderColor: string
  layoutBackground: string
  transparentBackground: boolean
  transparentBackgroundAlpha: number

  setBackgroundColor: (v: string) => void
  setActivePaneOpacity: (v: number) => void
  setInactivePaneOpacity: (v: number) => void
  setActiveBorderColor: (v: string) => void
  setLayoutBackground: (v: string) => void
  setTransparentBackground: (v: boolean) => void
  setTransparentBackgroundAlpha: (v: number) => void

  borderSize: number
  showPaneHeaders: boolean
  defaultPaneWidth: number
  minPaneWidth: number
  widthPresets: number[]
  heightPresets: number[]
  gaps: number
  outerTopGap: number
  outerRightGap: number
  outerBottomGap: number
  outerLeftGap: number
  singlePaneFullWidth: boolean
  centerFocusedColumn: 'never' | 'always' | 'on-overflow'
  alwaysCenterSingleColumn: boolean
  defaultColumnDisplay: 'normal' | 'tabbed'
  layoutAnimations: boolean
  layoutAnimationStiffness: number
  layoutAnimationDampingRatio: number
  floatingDefaultWidth: number
  floatingDefaultHeight: number
  tabBarMode: 'normal' | 'floating'
  statusBarMode: 'normal' | 'floating'

  setBorderSize: (v: number) => void
  setShowPaneHeaders: (v: boolean) => void
  setDefaultPaneWidth: (v: number) => void
  setMinPaneWidth: (v: number) => void
  setWidthPresets: (v: number[]) => void
  setHeightPresets: (v: number[]) => void
  setGaps: (v: number) => void
  setOuterTopGap: (v: number) => void
  setOuterRightGap: (v: number) => void
  setOuterBottomGap: (v: number) => void
  setOuterLeftGap: (v: number) => void
  setSinglePaneFullWidth: (v: boolean) => void
  setCenterFocusedColumn: (v: 'never' | 'always' | 'on-overflow') => void
  setAlwaysCenterSingleColumn: (v: boolean) => void
  setDefaultColumnDisplay: (v: 'normal' | 'tabbed') => void
  setLayoutAnimations: (v: boolean) => void
  setLayoutAnimationStiffness: (v: number) => void
  setLayoutAnimationDampingRatio: (v: number) => void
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
  sequenceTimeoutMs: 0,
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setSettingsTab: (tab) => set({ settingsTab: tab }),
  setLeaderHintMode: (mode) => { updateConfig('general', 'leaderHintMode', mode); set({ leaderHintMode: mode }) },
  setSequenceTimeoutMs: (ms) => {
    const value = Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : DEFAULT_SEQUENCE_TIMEOUT_MS
    updateConfig('general', 'sequenceTimeoutMs', value)
    set({ sequenceTimeoutMs: value })
  },

  backgroundColor: '',
  activePaneOpacity: 100,
  inactivePaneOpacity: 60,
  activeBorderColor: '',
  layoutBackground: '',
  transparentBackground: false,
  transparentBackgroundAlpha: 0.5,

  setBackgroundColor: (v) => { updateConfig('appearance', 'sidebar_background_color', v); set({ backgroundColor: v }) },
  setActivePaneOpacity: (v) => { updateConfig('appearance', 'active_pane_opacity', v); set({ activePaneOpacity: v }) },
  setInactivePaneOpacity: (v) => { updateConfig('appearance', 'inactive_pane_opacity', v); set({ inactivePaneOpacity: v }) },
  setActiveBorderColor: (v) => { updateConfig('appearance', 'active_border_color', v); set({ activeBorderColor: v }) },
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
  widthPresets: [0.33, 0.5, 0.66, 0.8],
  heightPresets: [0.33, 0.5, 0.66],
  gaps: 6,
  outerTopGap: 6,
  outerRightGap: 6,
  outerBottomGap: 6,
  outerLeftGap: 6,
  singlePaneFullWidth: false,
  centerFocusedColumn: 'never',
  alwaysCenterSingleColumn: false,
  defaultColumnDisplay: 'normal',
  layoutAnimations: true,
  layoutAnimationStiffness: DEFAULT_LAYOUT_ANIMATION_STIFFNESS,
  layoutAnimationDampingRatio: DEFAULT_LAYOUT_ANIMATION_DAMPING_RATIO,
  floatingDefaultWidth: 0.46,
  floatingDefaultHeight: 0.52,
  tabBarMode: 'normal',
  statusBarMode: 'normal',

  setBorderSize: (v) => { updateConfig('layout', 'border_size', v); set({ borderSize: v }) },
  setShowPaneHeaders: (v) => { updateConfig('layout', 'show_pane_headers', v); set({ showPaneHeaders: v }) },
  setDefaultPaneWidth: (v) => { updateConfig('layout', 'default_pane_width', v); set({ defaultPaneWidth: v }) },
  setMinPaneWidth: (v) => { updateConfig('layout', 'min_pane_width', v); set({ minPaneWidth: v }) },
  setWidthPresets: (v) => { updateConfig('layout', 'width_presets', v); set({ widthPresets: v }) },
  setHeightPresets: (v) => { updateConfig('layout', 'height_presets', v); set({ heightPresets: v }) },
  setGaps: (v) => {
    const value = Math.max(0, Math.min(64, Math.round(v)))
    updateConfig('layout', 'gaps', value)
    set({ gaps: value })
  },
  setOuterTopGap: (v) => {
    const value = Math.max(0, Math.min(64, Math.round(v)))
    updateConfig('layout', 'outer_top_gap', value)
    set({ outerTopGap: value })
  },
  setOuterRightGap: (v) => {
    const value = Math.max(0, Math.min(64, Math.round(v)))
    updateConfig('layout', 'outer_right_gap', value)
    set({ outerRightGap: value })
  },
  setOuterBottomGap: (v) => {
    const value = Math.max(0, Math.min(64, Math.round(v)))
    updateConfig('layout', 'outer_bottom_gap', value)
    set({ outerBottomGap: value })
  },
  setOuterLeftGap: (v) => {
    const value = Math.max(0, Math.min(64, Math.round(v)))
    updateConfig('layout', 'outer_left_gap', value)
    set({ outerLeftGap: value })
  },
  setSinglePaneFullWidth: (v) => { updateConfig('layout', 'single_pane_full_width', v); set({ singlePaneFullWidth: v }) },
  setCenterFocusedColumn: (v) => { updateConfig('layout', 'center_focused_column', v); set({ centerFocusedColumn: v }) },
  setAlwaysCenterSingleColumn: (v) => { updateConfig('layout', 'always_center_single_column', v); set({ alwaysCenterSingleColumn: v }) },
  setDefaultColumnDisplay: (v) => { updateConfig('layout', 'default_column_display', v); set({ defaultColumnDisplay: v }) },
  setLayoutAnimations: (v) => { updateConfig('layout', 'layout_animations', v); set({ layoutAnimations: v }) },
  setLayoutAnimationStiffness: (v) => {
    const value = clampLayoutAnimationStiffness(v)
    updateConfig('layout', 'layout_animation_stiffness', value)
    set({ layoutAnimationStiffness: value })
  },
  setLayoutAnimationDampingRatio: (v) => {
    const value = clampLayoutAnimationDampingRatio(v)
    updateConfig('layout', 'layout_animation_damping_ratio', value)
    set({ layoutAnimationDampingRatio: value })
  },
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
