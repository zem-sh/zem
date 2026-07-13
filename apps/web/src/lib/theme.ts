export interface ThemeDefinition {
  id: string
  name: string
  colors: {
    light: Record<string, string>
    dark: Record<string, string>
  }
}

export const themes: ThemeDefinition[] = [
  {
    id: 'default',
    name: 'Default',
    colors: {
      light: {
        '--background': 'oklch(95.31% 0.0055 286.29)',
        '--foreground': 'oklch(0.145 0 0)',
        '--playground': 'oklch(0.1684 0 0)',
        '--card': 'oklch(1 0 0)',
        '--card-foreground': 'oklch(0.145 0 0)',
        '--popover': 'oklch(1 0 0)',
        '--popover-foreground': 'oklch(0.145 0 0)',
        '--primary': 'oklch(0.488 0.243 264.376)',
        '--primary-foreground': 'oklch(0.97 0.014 254.604)',
        '--secondary': 'oklch(0.967 0.001 286.375)',
        '--secondary-foreground': 'oklch(0.21 0.006 285.885)',
        '--muted': 'oklch(0.95 0 0)',
        '--muted-foreground': 'oklch(0.556 0 0)',
        '--accent': 'oklch(0.97 0 0)',
        '--accent-foreground': 'oklch(0.205 0 0)',
        '--destructive': 'oklch(0.577 0.245 27.325)',
        '--destructive-foreground': 'oklch(0.577 0.245 27.325)',
        '--border': 'oklch(0.9067 0 0)',
        '--input': 'oklch(0.922 0 0)',
        '--ring': 'oklch(0.708 0 0)',
        '--pane': '#0d0d0d',
      },
      dark: {
        '--background': '#000000',
        '--foreground': 'lch(100 0 272)',
        '--playground': '#080808',
        '--card': 'lch(7.67 0.75 272)',
        '--card-foreground': 'oklch(0.985 0 0)',
        '--popover': 'lch(1.82 0 272)',
        '--popover-foreground': 'oklch(0.985 0 0)',
        '--primary': '#024FF5',
        '--primary-foreground': 'oklch(0.97 0.014 254.604)',
        '--secondary': 'oklch(0.274 0.006 286.033)',
        '--secondary-foreground': 'oklch(0.985 0 0)',
        '--muted': 'oklch(0.26 0 0)',
        '--muted-foreground': 'oklch(68.95% 0 23.13)',
        '--accent': 'oklch(0.269 0 0)',
        '--accent-foreground': 'oklch(68.91% 0 119.02)',
        '--destructive': 'oklch(0.704 0.191 22.216)',
        '--destructive-foreground': 'oklch(0.985 0 0)',
        '--border': 'rgb(20, 20, 20)',
        '--input': 'oklch(1 0 0 / 15%)',
        '--ring': 'oklch(0.556 0 0)',
        '--pane': '#0d0d0d',
      },
    },
  }
]

export const themeVariantToTerminalTheme: Record<string, { dark: string; light: string }> = {
  default: { dark: 'Default Style Dark', light: 'Default Style Light' },
  amoled: { dark: 'Ultra Dark', light: '' },
  catppuccin: { dark: 'Catppuccin Mocha', light: 'Catppuccin Latte' },
  dracula: { dark: 'Dracula', light: 'Dracula' },
  'one-dark-pro': { dark: 'Atom One Dark', light: 'Atom One Light' },
  'tokyo-night': { dark: 'TokyoNight', light: 'TokyoNight Day' },
  nord: { dark: 'Nord', light: 'Nord Light' },
  gruvbox: { dark: 'Gruvbox Dark', light: 'Gruvbox Light' },
  solarized: { dark: 'Solarized Dark Higher Contrast', light: 'Solarized Darcula' },
}

export function getThemeColors(themeId: string, mode: 'dark' | 'light'): Record<string, string> | null {
  const theme = themes.find(t => t.id === themeId)
  if (!theme) return null
  return theme.colors[mode]
}

export function applyTheme(themeId: string, mode: 'dark' | 'light') {
  const vars = getThemeColors(themeId, mode)
  if (!vars) return

  const keys = Object.keys(vars) as string[]
  const existing = new Set<string>()
  for (let i = 0; i < document.documentElement.style.length; i++) {
    const name = document.documentElement.style.item(i)
    if (name && name.startsWith('--')) existing.add(name)
  }

  existing.forEach(key => {
    if (!keys.includes(key)) {
      document.documentElement.style.removeProperty(key)
    }
  })

  Object.entries(vars).forEach(([key, value]) => {
    document.documentElement.style.setProperty(key, value)
  })
}
