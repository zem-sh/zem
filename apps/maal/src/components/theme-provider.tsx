import { createContext, useContext, useEffect, useState } from "react"
import { applyTheme, themeVariantToTerminalTheme } from "@/lib/theme"
import { useTerminalSettings } from "@maal/terminal-pane"
import { updateConfig, getConfig } from "@/lib/config"

type Theme = "dark" | "light" | "system"

type ThemeProviderProps = {
  children: React.ReactNode
  defaultTheme?: Theme
}

type ThemeProviderState = {
  theme: Theme
  setTheme: (theme: Theme) => void
}

const initialState: ThemeProviderState = {
  theme: "system",
  setTheme: () => null,
}

const ThemeProviderContext = createContext<ThemeProviderState>(initialState)

export function ThemeProvider({
  children,
  defaultTheme = "system",
  ...props
}: ThemeProviderProps) {
  const [theme, setTheme] = useState<Theme>(() => {
    const config = getConfig()
    return (config.general.theme as Theme) || defaultTheme
  })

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
    applyTheme('default', resolved)

    const terminalTheme = themeVariantToTerminalTheme['default']?.[resolved]
    if (terminalTheme !== undefined) {
      useTerminalSettings.getState().setActiveTheme(terminalTheme)
    }
  }, [theme])

  useEffect(() => {
    if (theme !== "system") return
    const mq = window.matchMedia("(prefers-color-scheme: dark)")
    const handler = () => {
      const resolved = mq.matches ? "dark" : "light"
      document.documentElement.classList.remove("dark", "light")
      document.documentElement.classList.add(resolved)
      applyTheme('default', resolved)
      const terminalTheme = themeVariantToTerminalTheme['default']?.[resolved]
      if (terminalTheme !== undefined) {
        useTerminalSettings.getState().setActiveTheme(terminalTheme)
      }
    }
    mq.addEventListener("change", handler)
    return () => mq.removeEventListener("change", handler)
  }, [theme])

  const value = {
    theme,
    setTheme: (theme: Theme) => {
      updateConfig('general', 'theme', theme)
      setTheme(theme)
    },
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
