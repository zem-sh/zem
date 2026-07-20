import { createContext, useContext, useEffect, useState } from "react"
import { applyTheme, themeVariantToTerminalTheme } from "@/lib/theme"
import { useTerminalSettings } from "@zem/terminal-pane"
import { updateConfig, getConfig } from "@/lib/config"
import { useThemeVariantStore } from "@/store/theme-store"

type Theme = "dark" | "light" | "system"

type ThemeProviderProps = {
  children: React.ReactNode
  defaultTheme?: Theme
}

type ThemeProviderState = {
  theme: Theme
  setTheme: (theme: Theme) => void
}

const ThemeProviderContext = createContext<ThemeProviderState>({
  theme: "system",
  setTheme: () => null,
})

function resolveTheme(theme: Theme): 'dark' | 'light' {
  if (theme === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return theme
}

export function ThemeProvider({
  children,
  defaultTheme = "system",
  ...props
}: ThemeProviderProps) {
  const [theme, setTheme] = useState<Theme>(() => {
    return (getConfig().general.theme as Theme) || defaultTheme
  })

  const variant = useThemeVariantStore(s => s.variant)

  useEffect(() => {
    const root = document.documentElement
    const resolved = resolveTheme(theme)

    root.classList.remove("light", "dark")
    root.classList.add(resolved)

    applyTheme(variant, resolved)

    const terminalTheme = themeVariantToTerminalTheme[variant]?.[resolved]
    if (terminalTheme !== undefined) {
      useTerminalSettings.getState().setActiveTheme(terminalTheme)
    }
  }, [theme, variant])

  useEffect(() => {
    if (theme !== "system") return
    const mq = window.matchMedia("(prefers-color-scheme: dark)")
    const handler = () => {
      const resolved = mq.matches ? 'dark' : 'light'
      const root = document.documentElement
      root.classList.remove("dark", "light")
      root.classList.add(resolved)

      const v = useThemeVariantStore.getState()
      applyTheme(v.variant, resolved)

      const terminalTheme = themeVariantToTerminalTheme[v.variant]?.[resolved]
      if (terminalTheme !== undefined) {
        useTerminalSettings.getState().setActiveTheme(terminalTheme)
      }
    }
    mq.addEventListener("change", handler)
    return () => mq.removeEventListener("change", handler)
  }, [theme])

  return (
    <ThemeProviderContext.Provider
      {...props}
      value={{
        theme,
        setTheme: (t) => {
          updateConfig('general', 'theme', t)
          setTheme(t)
        },
      }}
    >
      {children}
    </ThemeProviderContext.Provider>
  )
}

export const useTheme = () => {
  const ctx = useContext(ThemeProviderContext)
  if (!ctx) throw new Error("useTheme must be used within a ThemeProvider")
  return ctx
}
