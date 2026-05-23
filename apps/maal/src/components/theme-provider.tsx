import { createContext, useContext, useEffect, useState, useCallback } from "react"
import { applyTheme, themeVariantToTerminalTheme } from "@/lib/themes"
import { useTerminalSettings } from "@/store/terminal-settings-store"

type Theme = "dark" | "light" | "system"

type ThemeProviderProps = {
  children: React.ReactNode
  defaultTheme?: Theme
  defaultThemeVariant?: string
  storageKey?: string
  themeVariantStorageKey?: string
}

type ThemeProviderState = {
  theme: Theme
  setTheme: (theme: Theme) => void
  themeVariant: string
  setThemeVariant: (variant: string) => void
}

const initialState: ThemeProviderState = {
  theme: "system",
  setTheme: () => null,
  themeVariant: "default",
  setThemeVariant: () => null,
}

const ThemeProviderContext = createContext<ThemeProviderState>(initialState)

export function ThemeProvider({
  children,
  defaultTheme = "system",
  defaultThemeVariant = "default",
  storageKey = "vite-ui-theme",
  themeVariantStorageKey = "vite-ui-theme-variant",
  ...props
}: ThemeProviderProps) {
  const [theme, setTheme] = useState<Theme>(
    () => (localStorage.getItem(storageKey) as Theme) || defaultTheme
  )
  const [themeVariant, setThemeVariantState] = useState<string>(
    () => localStorage.getItem(themeVariantStorageKey) || defaultThemeVariant
  )

  const setThemeVariant = useCallback((variant: string) => {
    localStorage.setItem(themeVariantStorageKey, variant)
    setThemeVariantState(variant)
  }, [themeVariantStorageKey])

  useEffect(() => {
    const root = window.document.documentElement

    root.classList.remove("light", "dark")

    let resolved = theme as 'dark' | 'light'
    if (theme === "system") {
      resolved = window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
    }

    root.classList.add(resolved)
    applyTheme(themeVariant, resolved)

    const terminalTheme = themeVariantToTerminalTheme[themeVariant]?.[resolved]
    if (terminalTheme !== undefined) {
      useTerminalSettings.getState().setActiveTheme(terminalTheme)
    }
  }, [theme, themeVariant])

  useEffect(() => {
    if (theme !== "system") return
    const mq = window.matchMedia("(prefers-color-scheme: dark)")
    const handler = () => {
      const resolved = mq.matches ? "dark" : "light"
      document.documentElement.classList.remove("dark", "light")
      document.documentElement.classList.add(resolved)
      applyTheme(themeVariant, resolved)
      const terminalTheme = themeVariantToTerminalTheme[themeVariant]?.[resolved]
      if (terminalTheme !== undefined) {
        useTerminalSettings.getState().setActiveTheme(terminalTheme)
      }
    }
    mq.addEventListener("change", handler)
    return () => mq.removeEventListener("change", handler)
  }, [theme, themeVariant])

  const value = {
    theme,
    setTheme: (theme: Theme) => {
      localStorage.setItem(storageKey, theme)
      setTheme(theme)
    },
    themeVariant,
    setThemeVariant,
  }

  return (
    <ThemeProviderContext.Provider {...props} value={value}>
      {children}
    </ThemeProviderContext.Provider>
  )
}

export const useTheme = () => {
  const context = useContext(ThemeProviderContext)

  if (context === undefined)
    throw new Error("useTheme must be used within a ThemeProvider")

  return context
}
