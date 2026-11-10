import { create } from 'zustand'
import { updateConfig, getConfig, saveConfig } from '@/lib/config'
import { applyTheme } from '@/lib/theme'

const CUSTOM_STORAGE_KEY = 'zem-custom-theme'

interface ThemeVariantState {
  variant: string
  customColors: Record<string, string>
  setVariant: (id: string) => void
  setCustomColor: (varName: string, value: string) => void
  resetCustomColor: (varName: string) => void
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

/** Resolved mode, kept on the root element by the ThemeProvider. */
function currentMode(): 'dark' | 'light' {
  return document.documentElement.classList.contains('light') ? 'light' : 'dark'
}

export const useThemeVariantStore = create<ThemeVariantState>((set, get) => ({
  variant: getConfig().general.theme_variant || 'default',
  customColors: loadCustomColors(),

  setVariant: (id: string) => {
    updateConfig('general', 'theme_variant', id)
    if (id !== get().variant) {
      // A variant is a full color scheme: drop manual overrides so they don't
      // leak into the new one, and apply it now so render-time CSS var reads
      // in the settings dialog see the new values.
      saveCustomColors({})
      applyTheme(id, currentMode())
      set({ variant: id, customColors: {} })
    }
    saveConfig()
  },

  setCustomColor: (varName: string, value: string) => {
    const customColors = { ...get().customColors, [varName]: value }
    saveCustomColors(customColors)
    set({ customColors })
  },

  resetCustomColor: (varName: string) => {
    const customColors = { ...get().customColors }
    delete customColors[varName]
    saveCustomColors(customColors)
    set({ customColors })
  },
}))
