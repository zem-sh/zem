import { create } from 'zustand'
import { updateConfig, getConfig, saveConfig } from '@/lib/config'

const CUSTOM_STORAGE_KEY = 'zem-custom-theme'

interface ThemeVariantState {
  variant: string
  customColors: Record<string, string>
  setVariant: (id: string) => void
  setCustomColor: (varName: string, value: string) => void
}

function loadCustomColors(): Record<string, string> {
  try {
    const raw = localStorage.getItem(CUSTOM_STORAGE_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

function saveCustomColors(colors: Record<string, string>) {
  localStorage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify(colors))
}

export const useThemeVariantStore = create<ThemeVariantState>((set, get) => ({
  variant: getConfig().general.theme_variant || 'default',
  customColors: loadCustomColors(),

  setVariant: (id: string) => {
    updateConfig('general', 'theme_variant', id)
    set({ variant: id })
    saveConfig()
  },

  setCustomColor: (varName: string, value: string) => {
    const customColors = { ...get().customColors, [varName]: value }
    saveCustomColors(customColors)
    set({ customColors })
  },
}))
