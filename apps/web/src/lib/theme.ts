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
        '--background': 'hsl(217.9deg 20.3% 96.7%)',
        '--foreground': 'hsl(300deg 0% 3.9%)',
        '--card': 'hsl(0deg 0% 97.5%)',
        '--card-foreground': 'hsl(300deg 0% 3.9%)',
        '--pane': 'hsl(0deg 0% 100%)',
        '--popover': 'hsl(0deg 0% 100%)',
        '--popover-foreground': 'hsl(300deg 0% 3.9%)',
        '--primary': 'hsl(225.3deg 84.1% 49%)',
        '--primary-foreground': 'hsl(213.8deg 96.5% 96.8%)',
        '--secondary': 'hsl(226.8deg 17.7% 93.6%)',
        '--secondary-foreground': 'hsl(240deg 6% 10%)',
        '--muted': 'hsl(315deg 0% 93.4%)',
        '--muted-foreground': 'hsl(300deg 0% 45.2%)',
        '--accent': 'hsl(300deg 0% 96.1%)',
        '--accent-foreground': 'hsl(330deg 0% 9.1%)',
        '--destructive': 'hsl(351.7deg 100% 40.5%)',
        '--destructive-foreground': 'hsl(351.7deg 100% 40.5%)',
        '--border': 'hsl(0deg 0% 92.5%)',
        '--input': 'hsl(330deg 0% 89.8%)',
        '--ring': 'hsl(300deg 0% 63%)',
      },
      dark: {
        '--background': 'hsl(0, 0%, 0%)',
        '--foreground': 'hsl(0deg 0% 100%)',
        '--card': 'hsl(224.9deg 2.8% 9.1%)',
        '--card-foreground': 'hsl(0deg 0% 98%)',
        '--popover': 'hsl(91.8deg 0% 2.6%)',
        '--popover-foreground': 'hsl(0deg 0% 98%)',
        '--primary': 'hsl(217, 92%, 60%)',
        '--primary-foreground': 'hsl(213.8deg 96.5% 96.8%)',
        '--secondary': 'hsl(0, 0%, 4%)',
        '--secondary-foreground': 'hsl(0deg 0% 98%)',
        '--muted': 'hsl(300deg 0% 14.1%)',
        '--muted-foreground': 'hsl(240deg 0% 60.8%)',
        '--accent': 'hsl(300deg 0% 14.9%)',
        '--accent-foreground': 'hsl(270deg 0% 60.7%)',
        '--destructive': 'hsl(358.8deg 100% 69.8%)',
        '--destructive-foreground': 'hsl(0deg 0% 98%)',
        '--border': 'hsl(0, 0.5%, 13.43%)',
        '--input': 'hsl(0deg 0% 100% / 15%)',
        '--ring': 'hsl(300deg 0% 45.2%)',
        '--pane': 'hsl(224.9deg 2.8% 9.1%)',
      },
    },
  },
  {
    id: 'claude',
    name: 'Claude',
    colors: {
      light: {
        '--background': 'hsl(60, 11%, 96%)',
        '--foreground': 'hsl(30deg 15% 12%)',
        '--card': 'hsl(45, 39%, 97%)',
        '--card-foreground': 'hsl(30deg 15% 12%)',
        '--pane': 'hsl(0, 0%, 100%)',
        '--popover': 'hsl(0deg 0% 100%)',
        '--popover-foreground': 'hsl(30deg 15% 12%)',
        '--primary': 'hsl(16deg 50% 52%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(60, 12%, 97%)',
        '--secondary-foreground': 'hsl(30deg 10% 25%)',
        '--muted': 'hsl(30deg 6% 92%)',
        '--muted-foreground': 'hsl(30deg 5% 45%)',
        '--accent': 'hsl(30deg 8% 88%)',
        '--accent-foreground': 'hsl(30deg 10% 20%)',
        '--destructive': 'hsl(0deg 72% 51%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(60, 4%, 84%)',
        '--input': 'hsl(30deg 6% 88%)',
        '--ring': 'hsl(16deg 50% 52%)',
      },
      dark: {
        '--background': 'hsl(30deg 8% 11%)',
        '--foreground': 'hsl(30deg 10% 88%)',
        '--card': 'hsl(30deg 6% 14%)',
        '--card-foreground': 'hsl(30deg 10% 88%)',
        '--popover': 'hsl(30deg 6% 14%)',
        '--popover-foreground': 'hsl(30deg 10% 88%)',
        '--primary': 'hsl(16deg 55% 55%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(30deg 6% 9%)',
        '--secondary-foreground': 'hsl(30deg 8% 82%)',
        '--muted': 'hsl(30deg 4% 16%)',
        '--muted-foreground': 'hsl(30deg 5% 55%)',
        '--accent': 'hsl(30deg 5% 20%)',
        '--accent-foreground': 'hsl(30deg 8% 78%)',
        '--destructive': 'hsl(0deg 65% 55%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(30deg 4% 16%)',
        '--input': 'hsl(30deg 4% 18%)',
        '--ring': 'hsl(16deg 55% 55%)',
        '--pane': 'hsl(30deg 6% 12%)',
      },
    },
  },
  {
    id: 'catppuccin',
    name: 'Catppuccin',
    colors: {
      light: {
        '--background': 'hsl(220deg 23% 95%)',
        '--foreground': 'hsl(234deg 16% 35%)',
        '--card': 'hsl(0deg 0% 100%)',
        '--card-foreground': 'hsl(234deg 16% 35%)',
        '--pane': 'hsl(0deg 0% 100%)',
        '--popover': 'hsl(0deg 0% 100%)',
        '--popover-foreground': 'hsl(234deg 16% 35%)',
        '--primary': 'hsl(266deg 85% 58%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(220deg 22% 92%)',
        '--secondary-foreground': 'hsl(234deg 16% 35%)',
        '--muted': 'hsl(220deg 23% 95%)',
        '--muted-foreground': 'hsl(233deg 10% 47%)',
        '--accent': 'hsl(223deg 16% 83%)',
        '--accent-foreground': 'hsl(234deg 16% 35%)',
        '--destructive': 'hsl(347deg 87% 44%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(223deg 16% 83%)',
        '--input': 'hsl(223deg 16% 83%)',
        '--ring': 'hsl(266deg 85% 58%)',
      },
      dark: {
        '--background': 'hsl(240deg 21% 12%)',
        '--foreground': 'hsl(226deg 64% 88%)',
        '--card': 'hsl(237deg 16% 23%)',
        '--card-foreground': 'hsl(226deg 64% 88%)',
        '--popover': 'hsl(237deg 16% 23%)',
        '--popover-foreground': 'hsl(226deg 64% 88%)',
        '--primary': 'hsl(267deg 84% 81%)',
        '--primary-foreground': 'hsl(240deg 21% 15%)',
        '--secondary': 'hsl(240deg 21% 15%)',
        '--secondary-foreground': 'hsl(226deg 64% 88%)',
        '--muted': 'hsl(234deg 13% 31%)',
        '--muted-foreground': 'hsl(228deg 24% 72%)',
        '--accent': 'hsl(237deg 16% 23%)',
        '--accent-foreground': 'hsl(226deg 64% 88%)',
        '--destructive': 'hsl(343deg 81% 75%)',
        '--destructive-foreground': 'hsl(240deg 21% 15%)',
        '--border': 'hsl(234deg 13% 21%)',
        '--input': 'hsl(234deg 13% 31%)',
        '--ring': 'hsl(267deg 84% 81%)',
        '--pane': 'hsl(240deg 21% 17%)',
      },
    },
  },
  {
    id: 'dracula',
    name: 'Dracula',
    colors: {
      light: {
        '--background': 'hsl(231deg 15% 95%)',
        '--foreground': 'hsl(232deg 8% 20%)',
        '--card': 'hsl(0deg 0% 100%)',
        '--card-foreground': 'hsl(232deg 8% 20%)',
        '--pane': 'hsl(0deg 0% 100%)',
        '--popover': 'hsl(0deg 0% 100%)',
        '--popover-foreground': 'hsl(232deg 8% 20%)',
        '--primary': 'hsl(265deg 89% 78%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(231deg 12% 92%)',
        '--secondary-foreground': 'hsl(232deg 8% 20%)',
        '--muted': 'hsl(231deg 12% 90%)',
        '--muted-foreground': 'hsl(225deg 27% 51%)',
        '--accent': 'hsl(231deg 12% 88%)',
        '--accent-foreground': 'hsl(232deg 8% 20%)',
        '--destructive': 'hsl(0deg 100% 67%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(231deg 12% 85%)',
        '--input': 'hsl(231deg 12% 88%)',
        '--ring': 'hsl(265deg 89% 78%)',
      },
      dark: {
        '--background': 'hsl(231deg 15% 18%)',
        '--foreground': 'hsl(60deg 30% 96%)',
        '--card': 'hsl(232deg 14% 31%)',
        '--card-foreground': 'hsl(60deg 30% 96%)',
        '--popover': 'hsl(232deg 14% 31%)',
        '--popover-foreground': 'hsl(60deg 30% 96%)',
        '--primary': 'hsl(265deg 89% 78%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(231deg 14% 15%)',
        '--secondary-foreground': 'hsl(60deg 30% 96%)',
        '--muted': 'hsl(232deg 14% 31%)',
        '--muted-foreground': 'hsl(225deg 27% 51%)',
        '--accent': 'hsl(232deg 14% 31%)',
        '--accent-foreground': 'hsl(60deg 30% 96%)',
        '--destructive': 'hsl(0deg 100% 67%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(232deg 14% 31%)',
        '--input': 'hsl(232deg 14% 21%)',
        '--ring': 'hsl(265deg 89% 78%)',
        '--pane': 'hsl(231deg 14% 20%)',
      },
    },
  },
  {
    id: 'github',
    name: 'GitHub',
    colors: {
      light: {
        '--background': 'hsl(210deg 20% 98%)',
        '--foreground': 'hsl(212deg 92% 16%)',
        '--card': 'hsl(0deg 0% 100%)',
        '--card-foreground': 'hsl(212deg 92% 16%)',
        '--pane': 'hsl(0deg 0% 100%)',
        '--popover': 'hsl(0deg 0% 100%)',
        '--popover-foreground': 'hsl(212deg 92% 16%)',
        '--primary': 'hsl(212deg 92% 43%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(210deg 15% 95%)',
        '--secondary-foreground': 'hsl(212deg 92% 16%)',
        '--muted': 'hsl(210deg 15% 93%)',
        '--muted-foreground': 'hsl(212deg 9% 46%)',
        '--accent': 'hsl(210deg 15% 90%)',
        '--accent-foreground': 'hsl(212deg 92% 16%)',
        '--destructive': 'hsl(0deg 72% 51%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(210deg 15% 88%)',
        '--input': 'hsl(210deg 15% 90%)',
        '--ring': 'hsl(212deg 92% 43%)',
      },
      dark: {
        '--background': 'hsl(212deg 30% 5%)',
        '--foreground': 'hsl(210deg 25% 80%)',
        '--card': 'hsl(212deg 30% 10%)',
        '--card-foreground': 'hsl(210deg 25% 80%)',
        '--popover': 'hsl(212deg 30% 10%)',
        '--popover-foreground': 'hsl(210deg 25% 80%)',
        '--primary': 'hsl(212deg 92% 55%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(212deg 35% 7%)',
        '--secondary-foreground': 'hsl(210deg 25% 80%)',
        '--muted': 'hsl(212deg 25% 14%)',
        '--muted-foreground': 'hsl(212deg 15% 55%)',
        '--accent': 'hsl(212deg 25% 16%)',
        '--accent-foreground': 'hsl(210deg 25% 80%)',
        '--destructive': 'hsl(0deg 65% 55%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(212deg 25% 12%)',
        '--input': 'hsl(212deg 25% 14%)',
        '--ring': 'hsl(212deg 92% 55%)',
        '--pane': 'hsl(212deg 30% 8%)',
      },
    },
  },
  {
    id: 'vscode',
    name: 'VS Code',
    colors: {
      light: {
        '--background': 'hsl(210deg 20% 98%)',
        '--foreground': 'hsl(212deg 92% 16%)',
        '--card': 'hsl(0deg 0% 100%)',
        '--card-foreground': 'hsl(212deg 92% 16%)',
        '--pane': 'hsl(210deg 15% 95%)',
        '--popover': 'hsl(0deg 0% 100%)',
        '--popover-foreground': 'hsl(212deg 92% 16%)',
        '--primary': 'hsl(212deg 100% 40%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(210deg 15% 95%)',
        '--secondary-foreground': 'hsl(212deg 92% 16%)',
        '--muted': 'hsl(210deg 15% 93%)',
        '--muted-foreground': 'hsl(212deg 9% 46%)',
        '--accent': 'hsl(210deg 15% 90%)',
        '--accent-foreground': 'hsl(212deg 92% 16%)',
        '--destructive': 'hsl(0deg 72% 51%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(210deg 15% 88%)',
        '--input': 'hsl(210deg 15% 90%)',
        '--ring': 'hsl(212deg 100% 40%)',
      },
      dark: {
        '--background': 'hsl(220deg 30% 12%)',
        '--foreground': 'hsl(210deg 25% 80%)',
        '--card': 'hsl(220deg 25% 15%)',
        '--card-foreground': 'hsl(210deg 25% 80%)',
        '--popover': 'hsl(220deg 25% 15%)',
        '--popover-foreground': 'hsl(210deg 25% 80%)',
        '--primary': 'hsl(212deg 100% 55%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(220deg 25% 12%)',
        '--secondary-foreground': 'hsl(210deg 25% 80%)',
        '--muted': 'hsl(220deg 20% 20%)',
        '--muted-foreground': 'hsl(212deg 15% 55%)',
        '--accent': 'hsl(220deg 20% 18%)',
        '--accent-foreground': 'hsl(210deg 25% 80%)',
        '--destructive': 'hsl(0deg 65% 55%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(220deg 20% 22%)',
        '--input': 'hsl(220deg 20% 18%)',
        '--ring': 'hsl(212deg 100% 55%)',
        '--pane': 'hsl(220deg 25% 13%)',
      },
    },
  },
  {
    id: 'terminal',
    name: 'Terminal',
    colors: {
      light: {
        '--background': 'hsl(0 0% 0%)',
        '--foreground': 'hsl(135.2941 100% 50%)',
        '--card': 'hsl(0 0% 1.9608%)',
        '--card-foreground': 'hsl(135.2941 100% 50%)',
        '--popover': 'hsl(0 0% 0%)',
        '--popover-foreground': 'hsl(135.2941 100% 50%)',
        '--primary': 'hsl(135.2941 100% 50%)',
        '--primary-foreground': 'hsl(0 0% 0%)',
        '--secondary': 'hsl(120 100.0000% 11.5686%)',
        '--secondary-foreground': 'hsl(135.2941 100% 50%)',
        '--muted': 'hsl(120 100.0000% 5.0980%)',
        '--muted-foreground': 'hsl(127.1329 100% 28.0392%)',
        '--accent': 'hsl(135.2941 100% 50%)',
        '--accent-foreground': 'hsl(0 0% 0%)',
        '--destructive': 'hsl(0 100% 50%)',
        '--destructive-foreground': 'hsl(0 0% 100%)',
        '--border': 'hsl(120 100.0000% 11.5686%)',
        '--input': 'hsl(0 0% 0%)',
        '--ring': 'hsl(135.2941 100% 50%)',
        '--pane': 'hsl(0 0% 1.9608%)',
      },
      dark: {
        '--background': 'hsl(0 0% 0%)',
        '--foreground': 'hsl(135.2941 100% 50%)',
        '--card': 'hsl(0 0% 1.9608%)',
        '--card-foreground': 'hsl(135.2941 100% 50%)',
        '--popover': 'hsl(0 0% 0%)',
        '--popover-foreground': 'hsl(135.2941 100% 50%)',
        '--primary': 'hsl(135.2941 100% 50%)',
        '--primary-foreground': 'hsl(0 0% 0%)',
        '--secondary': 'hsl(120deg 91.38% 2.67%)',
        '--secondary-foreground': 'hsl(135.2941 100% 50%)',
        '--muted': 'hsl(120 100.0000% 5.0980%)',
        '--muted-foreground': 'hsl(127.1329 100% 28.0392%)',
        '--accent': 'hsl(135.2941 100% 50%)',
        '--accent-foreground': 'hsl(0 0% 0%)',
        '--destructive': 'hsl(0 100% 50%)',
        '--destructive-foreground': 'hsl(0 0% 100%)',
        '--border': 'hsl(120 100.0000% 11.5686%)',
        '--input': 'hsl(0 0% 0%)',
        '--ring': 'hsl(135.2941 100% 50%)',
        '--pane': 'hsl(0 0% 1.9608%)',
      },
    },
  },
]

export const themeVariants = [
  { id: 'default', name: 'Default' },
  { id: 'claude', name: 'Claude' },
  { id: 'catppuccin', name: 'Catppuccin' },
  { id: 'dracula', name: 'Dracula' },
  { id: 'github', name: 'GitHub' },
  { id: 'vscode', name: 'VS Code' },
  { id: 'terminal', name: 'Terminal' },
]

export const themeVariantToTerminalTheme: Record<string, { dark: string; light: string }> = {
  default: { dark: 'Default Style Dark', light: 'Default Style Light' },
  claude: { dark: 'Solarized Dark Higher Contrast', light: 'Solarized Darcula' },
  catppuccin: { dark: 'Catppuccin Mocha', light: 'Catppuccin Latte' },
  dracula: { dark: 'Dracula', light: 'Dracula' },
  github: { dark: 'GitHub Dark', light: 'GitHub Light' },
  vscode: { dark: 'Default Style Dark', light: 'Default Style Light' },
  terminal: { dark: 'Default Style Dark', light: 'Default Style Light' },
  amoled: { dark: 'Ultra Dark', light: '' },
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

export function applyTheme(themeId: string, mode: 'dark' | 'light'): Record<string, string> | null {
  const vars = getThemeColors(themeId, mode)
  if (!vars) return null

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

  return vars
}

/**
 * Overlay user-picked color overrides on top of the active theme. Must run
 * after `applyTheme`, which clears inline variables the theme doesn't define.
 */
export function applyCustomColors(colors: Record<string, string>): void {
  for (const [key, value] of Object.entries(colors)) {
    // `--border` styles every border in the app; pane borders are configured
    // per pane (see the tiling theme), so it is never a custom color here.
    if (key.startsWith('--') && key !== '--border' && value) {
      document.documentElement.style.setProperty(key, value)
    }
  }
}
