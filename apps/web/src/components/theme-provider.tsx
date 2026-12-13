import { createContext, useContext, useEffect, useMemo, useState } from "react"
import { applyTheme, applyThemeCss, rememberLoaderColors, themeForMode, type ThemeMode } from "@/lib/theme"
import { useThemeStore, type ThemeModeSetting } from "@/store/theme-store"

type ThemeProviderState = {
  theme: ThemeModeSetting
  /** Concrete `'dark' | 'light'` mode, resolved from `theme` (and the OS for `'system'`). */
  resolvedTheme: ThemeMode
  setTheme: (theme: ThemeModeSetting) => void
}

const ThemeProviderContext = createContext<ThemeProviderState>({
  theme: "dark",
  resolvedTheme: "dark",
  setTheme: () => null,
})

function useSystemPrefersDark(): boolean {
  const [dark, setDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = () => setDark(mq.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])
  return dark
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const mode = useThemeStore(s => s.mode)
  const themeId = useThemeStore(s => s.theme)
  const customThemes = useThemeStore(s => s.customThemes)
  const overrides = useThemeStore(s => s.overrides)
  const themeCssEnabled = useThemeStore(s => s.themeCssEnabled)
  const systemDark = useSystemPrefersDark()

  const resolved = mode === 'system' ? (systemDark ? 'dark' : 'light') : mode
  const active = useMemo(() => themeForMode(themeId, resolved, customThemes), [themeId, resolved, customThemes])
  // A theme pinned to one mode always shows that mode's `dark:` variants.
  const resolvedTheme = active.appearance ?? resolved

  useEffect(() => {
    const root = document.documentElement
    root.classList.remove("light", "dark")
    root.classList.add(resolvedTheme)
    const vars = applyTheme(active, overrides)
    applyThemeCss(themeCssEnabled ? active.css : undefined)
    rememberLoaderColors(vars)
  }, [active, resolvedTheme, overrides, themeCssEnabled])

  return (
    <ThemeProviderContext.Provider value={{ theme: mode, resolvedTheme, setTheme: useThemeStore.getState().setMode }}>
      {children}
    </ThemeProviderContext.Provider>
  )
}

export const useTheme = () => {
  const ctx = useContext(ThemeProviderContext)
  if (!ctx) throw new Error("useTheme must be used within a ThemeProvider")
  return ctx
}
