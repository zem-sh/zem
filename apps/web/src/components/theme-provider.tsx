import { createContext, useContext, useEffect, useState } from "react"
import { applyTheme, applyCustomColors, themeVariantToTerminalTheme } from "@/lib/theme"
import { setTerminalActiveTheme } from "@/lib/pane-runtime"
import { updateConfig, getConfig } from "@/lib/config"
import { useThemeVariantStore } from "@/store/theme-store"

type Theme = "dark" | "light" | "system"

type ThemeProviderProps = {
  children: React.ReactNode
  defaultTheme?: Theme
}

type ThemeProviderState = {
  theme: Theme
  /** Concrete `'dark' | 'light'` mode, resolved from `theme` (and the OS for `'system'`). */
  resolvedTheme: 'dark' | 'light'
  setTheme: (theme: Theme) => void
}

const ThemeProviderContext = createContext<ThemeProviderState>({
  theme: "system",
  resolvedTheme: "dark",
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
  const initialTheme = (getConfig().general.theme as Theme) || defaultTheme
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const [resolvedTheme, setResolvedTheme] = useState<'dark' | 'light'>(() => resolveTheme(initialTheme))

  const variant = useThemeVariantStore(s => s.variant)

  useEffect(() => {
    const root = document.documentElement
    const resolved = resolveTheme(theme)

    setResolvedTheme(resolved)
    root.classList.remove("light", "dark")
    root.classList.add(resolved)

    applyTheme(variant, resolved)
    applyCustomColors(useThemeVariantStore.getState().customColors)

    const terminalTheme = themeVariantToTerminalTheme[variant]?.[resolved]
    if (terminalTheme !== undefined) {
      setTerminalActiveTheme(terminalTheme)
    }
  }, [theme, variant])

  useEffect(() => {
    if (theme !== "system") return
    const mq = window.matchMedia("(prefers-color-scheme: dark)")
    const handler = () => {
      const resolved = mq.matches ? 'dark' : 'light'
      setResolvedTheme(resolved)
      const root = document.documentElement
      root.classList.remove("dark", "light")
      root.classList.add(resolved)

      const v = useThemeVariantStore.getState()
      applyTheme(v.variant, resolved)
      applyCustomColors(v.customColors)

      const terminalTheme = themeVariantToTerminalTheme[v.variant]?.[resolved]
      if (terminalTheme !== undefined) {
        setTerminalActiveTheme(terminalTheme)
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
        resolvedTheme,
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
