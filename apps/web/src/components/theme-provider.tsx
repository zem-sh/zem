import { createContext, useContext, useEffect, useMemo, useState } from "react"
import { applyTheme, applyThemeCss, rememberLoaderColors, themeForMode, withAlpha, type ThemeMode } from "@/lib/theme"
import { useThemeStore, type ThemeModeSetting } from "@/store/theme-store"
import { useSettingsStore } from "@/store/settings-store"
import { isTauri } from "@/lib/platform"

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
  const transparentBackground = useSettingsStore(s => s.transparentBackground)
  const transparentBackgroundAlpha = useSettingsStore(s => s.transparentBackgroundAlpha)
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
    // Only the desktop shell has a transparent window behind the page; the
    // browser client always keeps the opaque canvas colour.
    const bg = vars['--background']
    const sidebar = vars['--sidebar']
    // The floating sidebar needs the theme's solid sidebar colour so it can
    // build a denser frosted surface than the docked see-through alpha.
    if (sidebar) root.style.setProperty('--sidebar-solid', sidebar)
    if (isTauri() && transparentBackground && bg) {
      root.style.setProperty('--background', withAlpha(bg, transparentBackgroundAlpha))
      if (sidebar) root.style.setProperty('--sidebar', withAlpha(sidebar, transparentBackgroundAlpha))
    }
    // index.html paints the boot loader by setting an inline opaque background
    // on <html>. Drop it once the theme owns --background, otherwise that
    // inline colour hides the translucent body background.
    root.style.removeProperty('background')
  }, [active, resolvedTheme, overrides, themeCssEnabled, transparentBackground, transparentBackgroundAlpha])

  // Keep the native window vibrancy view and CSS backdrop compositing in sync
  // with the opt-in transparent-background setting. When transparency is off
  // the page is opaque, so both the vibrancy view and backdrop filters are
  // invisible work that costs WKWebView a full-window compositing pass.
  useEffect(() => {
    const root = document.documentElement
    const transparent = isTauri() && transparentBackground
    if (transparent) root.dataset.transparentBackground = 'true'
    else delete root.dataset.transparentBackground
    if (isTauri()) {
      void import('@tauri-apps/api/core')
        .then(({ invoke }) => invoke('set_transparent_background', { enabled: transparent }))
        .catch(() => {})
    }
  }, [transparentBackground])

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
