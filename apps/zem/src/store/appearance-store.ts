import { create } from 'zustand'
import { updateConfig } from '@/lib/config'

export type BackgroundType = 'solid' | 'gradient' | 'image'

interface AppearanceState {
  sidebarBackgroundColor: string
  sidebarBackgroundTransparency: number
  paneBackgroundColor: string
  noiseAmount: number
  activePaneOpacity: number
  inactivePaneOpacity: number
  activeBorderColor: string
  inactiveBorderColor: string
  backgroundType: BackgroundType
  background: string

  setSidebarBackgroundColor: (v: string) => void
  setSidebarBackgroundTransparency: (v: number) => void
  setPaneBackgroundColor: (v: string) => void
  setNoiseAmount: (v: number) => void
  setActivePaneOpacity: (v: number) => void
  setInactivePaneOpacity: (v: number) => void
  setActiveBorderColor: (v: string) => void
  setInactiveBorderColor: (v: string) => void
  setBackgroundType: (v: BackgroundType) => void
  setBackground: (v: string) => void
}

export const useAppearanceStore = create<AppearanceState>((set) => ({
  sidebarBackgroundColor: '',
  sidebarBackgroundTransparency: 100,
  paneBackgroundColor: '',
  noiseAmount: 0,
  activePaneOpacity: 100,
  inactivePaneOpacity: 60,
  activeBorderColor: 'hsl(var(--border))',
  inactiveBorderColor: 'hsl(var(--border))',
  backgroundType: 'solid',
  background: '',

  setSidebarBackgroundColor: (v) => { updateConfig('appearance', 'sidebar_background_color', v); set({ sidebarBackgroundColor: v }) },
  setSidebarBackgroundTransparency: (v) => { updateConfig('appearance', 'sidebar_background_transparency', v); set({ sidebarBackgroundTransparency: v }) },
  setPaneBackgroundColor: (v) => { updateConfig('appearance', 'pane_background_color', v); set({ paneBackgroundColor: v }) },
  setNoiseAmount: (v) => { updateConfig('appearance', 'noise_amount', v); set({ noiseAmount: v }) },
  setActivePaneOpacity: (v) => { updateConfig('appearance', 'active_pane_opacity', v); set({ activePaneOpacity: v }) },
  setInactivePaneOpacity: (v) => { updateConfig('appearance', 'inactive_pane_opacity', v); set({ inactivePaneOpacity: v }) },
  setActiveBorderColor: (v) => { updateConfig('appearance', 'active_border_color', v); set({ activeBorderColor: v }) },
  setInactiveBorderColor: (v) => { updateConfig('appearance', 'inactive_border_color', v); set({ inactiveBorderColor: v }) },
  setBackgroundType: (v) => { updateConfig('appearance', 'background_type', v); set({ backgroundType: v }) },
  setBackground: (v) => { updateConfig('appearance', 'background', v); set({ background: v }) },
}))
