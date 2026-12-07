/**
 * App color system. A theme is one JSON file:
 *
 *   { version, id, name, appearance?, colors: { background: "...", ... }, ansi?, css? }
 *
 * `colors` maps semantic keys (see THEME_TOKENS) to any CSS color. Each key
 * feeds the CSS custom properties the UI and every pane already consume, so
 * one file themes the whole app. Keys a theme omits fall back to the built-in
 * default palette for its mode, so a theme may be partial. `appearance` pins
 * the theme to dark or light; without it the same colors serve both modes.
 * `ansi` is an optional 16-entry terminal palette. `css` is arbitrary extra
 * CSS injected once into the document, for what a color map cannot reach.
 */

export interface ThemeDefinition {
  version: 1
  id: string
  name: string
  appearance?: 'dark' | 'light'
  colors: Record<string, string>
  ansi?: string[]
  css?: string
}

export type ThemeMode = 'dark' | 'light'

/** Semantic color keys → the CSS custom properties each one feeds. */
export const THEME_TOKENS: Record<string, string[]> = {
  canvas: ['--background'],
  chrome: ['--secondary'],
  surface: ['--popover'],
  surfaceRaised: ['--card'],
  pane: ['--pane'],
  text: ['--foreground'],
  textMuted: ['--muted-foreground'],
  border: ['--border'],
  input: ['--input'],
  focus: ['--ring'],
  accent: ['--primary'],
  accentForeground: ['--primary-foreground'],
  secondary: ['--muted'],
  secondaryForeground: ['--secondary-foreground'],
  muted: ['--accent'],
  mutedForeground: ['--accent-foreground'],
  error: ['--destructive'],
  errorForeground: ['--destructive-foreground'],
  errorSurface: ['--error-surface'],
  warning: ['--warning'],
  warningForeground: ['--warning-foreground'],
  warningSurface: ['--warning-surface'],
  update: ['--success'],
  updateForeground: ['--success-foreground'],
  updateSurface: ['--success-surface'],
  terminalBackground: ['--term-background'],
  terminalForeground: ['--term-foreground'],
  terminalCursor: ['--term-cursor'],
  terminalSelection: ['--term-selection-background'],
  terminalScrollbar: ['--term-scrollbar'],
  terminalScrollbarHover: ['--term-scrollbar-hover'],
}

export const DEFAULT_THEME_ID = 'default'

const mix = (color: string, pct: number) => `color-mix(in oklab, ${color} ${pct}%, transparent)`

/**
 * Keys the original shadcn-style palettes never had. Accent-tinted surfaces
 * derive from the theme's own colors with `color-mix`, so every theme gets
 * matching tints without listing them.
 */
const EXTRA: Record<ThemeMode, Record<string, string>> = {
  dark: {
    errorSurface: mix('var(--destructive)', 15),
    warning: 'hsl(38deg 92% 60%)',
    warningForeground: 'hsl(0deg 0% 10%)',
    warningSurface: mix('var(--warning)', 15),
    update: 'hsl(142deg 60% 55%)',
    updateForeground: 'hsl(0deg 0% 98%)',
    updateSurface: mix('var(--success)', 15),
    terminalSelection: mix('var(--term-cursor)', 35),
    terminalScrollbar: 'hsl(0deg 0% 25%)',
    terminalScrollbarHover: 'hsl(0deg 0% 35%)',
  },
  light: {
    errorSurface: mix('var(--destructive)', 10),
    warning: 'hsl(32deg 95% 44%)',
    warningForeground: 'hsl(0deg 0% 100%)',
    warningSurface: mix('var(--warning)', 12),
    update: 'hsl(142deg 70% 35%)',
    updateForeground: 'hsl(0deg 0% 100%)',
    updateSurface: mix('var(--success)', 10),
    terminalSelection: mix('var(--term-cursor)', 25),
    terminalScrollbar: 'hsl(0deg 0% 80%)',
    terminalScrollbarHover: 'hsl(0deg 0% 70%)',
  },
}

/** Built-in palettes, as the shadcn-style variables they were authored as. */
const PALETTES: Record<string, { name: string; dark: Record<string, string>; light: Record<string, string> }> = {
  default: {
    name: 'Default',
    dark: {
      '--background': 'hsl(0, 0%, 0%)', '--foreground': 'hsl(0deg 0% 100%)', '--card': 'hsl(0, 0%, 14%)', '--card-foreground': 'hsl(0deg 0% 98%)',
      '--popover': 'hsl(0, 0%, 5.49%)', '--popover-foreground': 'hsl(0deg 0% 98%)', '--primary': 'hsl(210, 99%, 45%)', '--primary-foreground': 'hsl(213.8deg 96.5% 96.8%)',
      '--secondary': 'hsl(0, 0%, 4%)', '--secondary-foreground': 'hsl(0deg 0% 98%)', '--muted': 'hsl(300deg 0% 14.1%)', '--muted-foreground': 'hsl(240deg 0% 60.8%)',
      '--accent': 'hsl(300deg 0% 14.9%)', '--accent-foreground': 'hsl(270deg 0% 60.7%)', '--destructive': 'hsl(358.8deg 100% 69.8%)', '--destructive-foreground': 'hsl(0deg 0% 98%)',
      '--border': 'hsl(0, 0.5%, 13.43%)', '--input': 'hsl(0deg 0% 100% / 15%)', '--ring': 'hsl(300deg 0% 45.2%)', '--pane': 'hsl(0, 0%, 9%)',
    },
    light: {
      '--background': 'hsl(217.9deg 20.3% 96.7%)', '--foreground': 'hsl(300deg 0% 3.9%)', '--card': 'hsl(0deg 0% 97.5%)', '--card-foreground': 'hsl(300deg 0% 3.9%)',
      '--popover': 'hsl(0deg 0% 100%)', '--popover-foreground': 'hsl(300deg 0% 3.9%)', '--primary': 'hsl(210, 99%, 45%)', '--primary-foreground': 'hsl(213.8deg 96.5% 96.8%)',
      '--secondary': 'hsl(226.8deg 17.7% 93.6%)', '--secondary-foreground': 'hsl(240deg 6% 10%)', '--muted': 'hsl(315deg 0% 93.4%)', '--muted-foreground': 'hsl(300deg 0% 41.2%)',
      '--accent': 'hsl(300deg 0% 96.1%)', '--accent-foreground': 'hsl(330deg 0% 9.1%)', '--destructive': 'hsl(351.7deg 100% 40.5%)', '--destructive-foreground': 'hsl(351.7deg 100% 40.5%)',
      '--border': 'hsl(0deg 0% 92.5%)', '--input': 'hsl(330deg 0% 89.8%)', '--ring': 'hsl(300deg 0% 63%)', '--pane': 'hsl(0deg 0% 100%)',
    },
  },
  claude: {
    name: 'Claude',
    dark: {
      '--background': 'hsl(30deg 8% 11%)', '--foreground': 'hsl(30deg 10% 88%)', '--card': 'hsl(30deg 6% 14%)', '--card-foreground': 'hsl(30deg 10% 88%)',
      '--popover': 'hsl(30deg 6% 14%)', '--popover-foreground': 'hsl(30deg 10% 88%)', '--primary': 'hsl(16deg 55% 55%)', '--primary-foreground': 'hsl(0deg 0% 100%)',
      '--secondary': 'hsl(30deg 6% 9%)', '--secondary-foreground': 'hsl(30deg 8% 82%)', '--muted': 'hsl(30deg 4% 16%)', '--muted-foreground': 'hsl(30deg 5% 55%)',
      '--accent': 'hsl(30deg 5% 20%)', '--accent-foreground': 'hsl(30deg 8% 78%)', '--destructive': 'hsl(0deg 65% 55%)', '--destructive-foreground': 'hsl(0deg 0% 100%)',
      '--border': 'hsl(30deg 4% 16%)', '--input': 'hsl(30deg 4% 18%)', '--ring': 'hsl(16deg 55% 55%)', '--pane': 'hsl(30deg 6% 12%)',
    },
    light: {
      '--background': 'hsl(60, 11%, 96%)', '--foreground': 'hsl(30deg 15% 12%)', '--card': 'hsl(45, 39%, 97%)', '--card-foreground': 'hsl(30deg 15% 12%)',
      '--popover': 'hsl(0deg 0% 100%)', '--popover-foreground': 'hsl(30deg 15% 12%)', '--primary': 'hsl(16deg 50% 52%)', '--primary-foreground': 'hsl(0deg 0% 100%)',
      '--secondary': 'hsl(60, 12%, 97%)', '--secondary-foreground': 'hsl(30deg 10% 25%)', '--muted': 'hsl(30deg 6% 92%)', '--muted-foreground': 'hsl(30deg 5% 43%)',
      '--accent': 'hsl(30deg 8% 88%)', '--accent-foreground': 'hsl(30deg 10% 20%)', '--destructive': 'hsl(0deg 72% 51%)', '--destructive-foreground': 'hsl(0deg 0% 100%)',
      '--border': 'hsl(60, 4%, 84%)', '--input': 'hsl(30deg 6% 88%)', '--ring': 'hsl(16deg 50% 52%)', '--pane': 'hsl(0, 0%, 100%)',
    },
  },
  catppuccin: {
    name: 'Catppuccin',
    dark: {
      '--background': 'hsl(240deg 21% 12%)', '--foreground': 'hsl(226deg 64% 88%)', '--card': 'hsl(237deg 16% 23%)', '--card-foreground': 'hsl(226deg 64% 88%)',
      '--popover': 'hsl(237deg 16% 23%)', '--popover-foreground': 'hsl(226deg 64% 88%)', '--primary': 'hsl(267deg 84% 81%)', '--primary-foreground': 'hsl(240deg 21% 15%)',
      '--secondary': 'hsl(240deg 21% 15%)', '--secondary-foreground': 'hsl(226deg 64% 88%)', '--muted': 'hsl(234deg 13% 31%)', '--muted-foreground': 'hsl(228deg 24% 72%)',
      '--accent': 'hsl(237deg 16% 23%)', '--accent-foreground': 'hsl(226deg 64% 88%)', '--destructive': 'hsl(343deg 81% 75%)', '--destructive-foreground': 'hsl(240deg 21% 15%)',
      '--border': 'hsl(234deg 13% 21%)', '--input': 'hsl(234deg 13% 31%)', '--ring': 'hsl(267deg 84% 81%)', '--pane': 'hsl(240deg 21% 17%)',
    },
    light: {
      '--background': 'hsl(220deg 23% 95%)', '--foreground': 'hsl(234deg 16% 35%)', '--card': 'hsl(0deg 0% 100%)', '--card-foreground': 'hsl(234deg 16% 35%)',
      '--popover': 'hsl(0deg 0% 100%)', '--popover-foreground': 'hsl(234deg 16% 35%)', '--primary': 'hsl(266deg 85% 58%)', '--primary-foreground': 'hsl(0deg 0% 100%)',
      '--secondary': 'hsl(220deg 22% 92%)', '--secondary-foreground': 'hsl(234deg 16% 35%)', '--muted': 'hsl(220deg 23% 95%)', '--muted-foreground': 'hsl(233deg 10% 43%)',
      '--accent': 'hsl(223deg 16% 83%)', '--accent-foreground': 'hsl(234deg 16% 35%)', '--destructive': 'hsl(347deg 87% 44%)', '--destructive-foreground': 'hsl(0deg 0% 100%)',
      '--border': 'hsl(223deg 16% 83%)', '--input': 'hsl(223deg 16% 83%)', '--ring': 'hsl(266deg 85% 58%)', '--pane': 'hsl(0deg 0% 100%)',
    },
  },
  dracula: {
    name: 'Dracula',
    dark: {
      '--background': 'hsl(231deg 15% 18%)', '--foreground': 'hsl(60deg 30% 96%)', '--card': 'hsl(232deg 14% 31%)', '--card-foreground': 'hsl(60deg 30% 96%)',
      '--popover': 'hsl(232deg 14% 31%)', '--popover-foreground': 'hsl(60deg 30% 96%)', '--primary': 'hsl(265deg 89% 78%)', '--primary-foreground': 'hsl(0deg 0% 100%)',
      '--secondary': 'hsl(231deg 14% 15%)', '--secondary-foreground': 'hsl(60deg 30% 96%)', '--muted': 'hsl(232deg 14% 31%)', '--muted-foreground': 'hsl(225deg 27% 75%)',
      '--accent': 'hsl(232deg 14% 31%)', '--accent-foreground': 'hsl(60deg 30% 96%)', '--destructive': 'hsl(0deg 100% 67%)', '--destructive-foreground': 'hsl(0deg 0% 100%)',
      '--border': 'hsl(232deg 14% 31%)', '--input': 'hsl(232deg 14% 21%)', '--ring': 'hsl(265deg 89% 78%)', '--pane': 'hsl(231deg 14% 20%)',
    },
    light: {
      '--background': 'hsl(231deg 15% 95%)', '--foreground': 'hsl(232deg 8% 20%)', '--card': 'hsl(0deg 0% 100%)', '--card-foreground': 'hsl(232deg 8% 20%)',
      '--popover': 'hsl(0deg 0% 100%)', '--popover-foreground': 'hsl(232deg 8% 20%)', '--primary': 'hsl(265deg 89% 78%)', '--primary-foreground': 'hsl(0deg 0% 100%)',
      '--secondary': 'hsl(231deg 12% 92%)', '--secondary-foreground': 'hsl(232deg 8% 20%)', '--muted': 'hsl(231deg 12% 90%)', '--muted-foreground': 'hsl(225deg 27% 46%)',
      '--accent': 'hsl(231deg 12% 88%)', '--accent-foreground': 'hsl(232deg 8% 20%)', '--destructive': 'hsl(0deg 100% 67%)', '--destructive-foreground': 'hsl(0deg 0% 100%)',
      '--border': 'hsl(231deg 12% 85%)', '--input': 'hsl(231deg 12% 88%)', '--ring': 'hsl(265deg 89% 78%)', '--pane': 'hsl(0, 0%, 100%)',
    },
  },
  github: {
    name: 'GitHub',
    dark: {
      '--background': 'hsl(212deg 30% 5%)', '--foreground': 'hsl(210deg 25% 80%)', '--card': 'hsl(212deg 30% 10%)', '--card-foreground': 'hsl(210deg 25% 80%)',
      '--popover': 'hsl(212deg 30% 10%)', '--popover-foreground': 'hsl(210deg 25% 80%)', '--primary': 'hsl(212deg 92% 55%)', '--primary-foreground': 'hsl(0deg 0% 100%)',
      '--secondary': 'hsl(212deg 35% 7%)', '--secondary-foreground': 'hsl(210deg 25% 80%)', '--muted': 'hsl(212deg 25% 14%)', '--muted-foreground': 'hsl(212deg 15% 55%)',
      '--accent': 'hsl(212deg 25% 16%)', '--accent-foreground': 'hsl(210deg 25% 80%)', '--destructive': 'hsl(0deg 65% 55%)', '--destructive-foreground': 'hsl(0deg 0% 100%)',
      '--border': 'hsl(212deg 25% 12%)', '--input': 'hsl(212deg 25% 14%)', '--ring': 'hsl(212deg 92% 55%)', '--pane': 'hsl(212deg 30% 8%)',
    },
    light: {
      '--background': 'hsl(210deg 20% 98%)', '--foreground': 'hsl(212deg 92% 16%)', '--card': 'hsl(0deg 0% 100%)', '--card-foreground': 'hsl(212deg 92% 16%)',
      '--popover': 'hsl(0deg 0% 100%)', '--popover-foreground': 'hsl(212deg 92% 16%)', '--primary': 'hsl(212deg 92% 43%)', '--primary-foreground': 'hsl(0deg 0% 100%)',
      '--secondary': 'hsl(210deg 15% 95%)', '--secondary-foreground': 'hsl(212deg 92% 16%)', '--muted': 'hsl(210deg 15% 93%)', '--muted-foreground': 'hsl(212deg 9% 43%)',
      '--accent': 'hsl(210deg 15% 90%)', '--accent-foreground': 'hsl(212deg 92% 16%)', '--destructive': 'hsl(0deg 72% 51%)', '--destructive-foreground': 'hsl(0deg 0% 100%)',
      '--border': 'hsl(210deg 15% 88%)', '--input': 'hsl(210deg 15% 90%)', '--ring': 'hsl(212deg 92% 43%)', '--pane': 'hsl(0deg 0% 100%)',
    },
  },
  vscode: {
    name: 'VS Code',
    dark: {
      '--background': 'hsl(220deg 30% 12%)', '--foreground': 'hsl(210deg 25% 80%)', '--card': 'hsl(220deg 25% 15%)', '--card-foreground': 'hsl(210deg 25% 80%)',
      '--popover': 'hsl(220deg 25% 15%)', '--popover-foreground': 'hsl(210deg 25% 80%)', '--primary': 'hsl(212deg 100% 55%)', '--primary-foreground': 'hsl(0deg 0% 100%)',
      '--secondary': 'hsl(220deg 25% 12%)', '--secondary-foreground': 'hsl(210deg 25% 80%)', '--muted': 'hsl(220deg 20% 20%)', '--muted-foreground': 'hsl(212deg 15% 55%)',
      '--accent': 'hsl(220deg 20% 18%)', '--accent-foreground': 'hsl(210deg 25% 80%)', '--destructive': 'hsl(0deg 65% 55%)', '--destructive-foreground': 'hsl(0deg 0% 100%)',
      '--border': 'hsl(220deg 20% 22%)', '--input': 'hsl(220deg 20% 18%)', '--ring': 'hsl(212deg 100% 55%)', '--pane': 'hsl(220deg 25% 13%)',
    },
    light: {
      '--background': 'hsl(210deg 20% 98%)', '--foreground': 'hsl(212deg 92% 16%)', '--card': 'hsl(0deg 0% 100%)', '--card-foreground': 'hsl(212deg 92% 16%)',
      '--popover': 'hsl(0deg 0% 100%)', '--popover-foreground': 'hsl(212deg 92% 16%)', '--primary': 'hsl(212deg 100% 40%)', '--primary-foreground': 'hsl(0deg 0% 100%)',
      '--secondary': 'hsl(210deg 15% 95%)', '--secondary-foreground': 'hsl(212deg 92% 16%)', '--muted': 'hsl(210deg 15% 93%)', '--muted-foreground': 'hsl(212deg 9% 43%)',
      '--accent': 'hsl(210deg 15% 90%)', '--accent-foreground': 'hsl(212deg 92% 16%)', '--destructive': 'hsl(0deg 72% 51%)', '--destructive-foreground': 'hsl(0deg 0% 100%)',
      '--border': 'hsl(210deg 15% 88%)', '--input': 'hsl(210deg 15% 90%)', '--ring': 'hsl(212deg 100% 40%)', '--pane': 'hsl(210deg 15% 95%)',
    },
  },
  terminal: {
    name: 'Terminal',
    dark: {
      '--background': 'hsl(0 0% 0%)', '--foreground': 'hsl(135.2941 100% 50%)', '--card': 'hsl(0 0% 1.9608%)', '--card-foreground': 'hsl(135.2941 100% 50%)',
      '--popover': 'hsl(0 0% 0%)', '--popover-foreground': 'hsl(135.2941 100% 50%)', '--primary': 'hsl(135.2941 100% 50%)', '--primary-foreground': 'hsl(0 0% 0%)',
      '--secondary': 'hsl(120 100.0000% 11.5686%)', '--secondary-foreground': 'hsl(135.2941 100% 50%)', '--muted': 'hsl(120 100.0000% 5.0980%)', '--muted-foreground': 'hsl(127.1329 100% 35.0392%)',
      '--accent': 'hsl(135.2941 100% 50%)', '--accent-foreground': 'hsl(0 0% 0%)', '--destructive': 'hsl(0 100% 50%)', '--destructive-foreground': 'hsl(0 0% 100%)',
      '--border': 'hsl(120 100.0000% 11.5686%)', '--input': 'hsl(0 0% 0%)', '--ring': 'hsl(135.2941 100% 50%)', '--pane': 'hsl(0 0% 1.9608%)',
    },
    light: {
      '--background': 'hsl(0 0% 0%)', '--foreground': 'hsl(135.2941 100% 50%)', '--card': 'hsl(0 0% 1.9608%)', '--card-foreground': 'hsl(135.2941 100% 50%)',
      '--popover': 'hsl(0 0% 0%)', '--popover-foreground': 'hsl(135.2941 100% 50%)', '--primary': 'hsl(135.2941 100% 50%)', '--primary-foreground': 'hsl(0 0% 0%)',
      '--secondary': 'hsl(120deg 91.38% 2.67%)', '--secondary-foreground': 'hsl(135.2941 100% 50%)', '--muted': 'hsl(120 100.0000% 5.0980%)', '--muted-foreground': 'hsl(127.1329 100% 28.0392%)',
      '--accent': 'hsl(135.2941 100% 50%)', '--accent-foreground': 'hsl(0 0% 0%)', '--destructive': 'hsl(0 100% 50%)', '--destructive-foreground': 'hsl(0 0% 100%)',
      '--border': 'hsl(120 100.0000% 11.5686%)', '--input': 'hsl(0 0% 0%)', '--ring': 'hsl(135.2941 100% 50%)', '--pane': 'hsl(0 0% 1.9608%)',
    },
  },
  amoled: {
    name: 'AMOLED',
    dark: {
      '--background': 'hsl(0deg 0% 0%)', '--foreground': 'hsl(0deg 0% 95%)', '--card': 'hsl(0deg 0% 6%)', '--card-foreground': 'hsl(0deg 0% 95%)',
      '--popover': 'hsl(0deg 0% 6%)', '--popover-foreground': 'hsl(0deg 0% 95%)', '--primary': 'hsl(217deg 92% 68%)', '--primary-foreground': 'hsl(0deg 0% 0%)',
      '--secondary': 'hsl(0deg 0% 10%)', '--secondary-foreground': 'hsl(0deg 0% 92%)', '--muted': 'hsl(0deg 0% 10%)', '--muted-foreground': 'hsl(0deg 0% 60%)',
      '--accent': 'hsl(0deg 0% 14%)', '--accent-foreground': 'hsl(0deg 0% 92%)', '--destructive': 'hsl(0deg 84% 68%)', '--destructive-foreground': 'hsl(0deg 0% 0%)',
      '--border': 'hsl(0deg 0% 16%)', '--input': 'hsl(0deg 0% 14%)', '--ring': 'hsl(217deg 92% 68%)', '--pane': 'hsl(0deg 0% 4%)',
    },
    light: {
      '--background': 'hsl(0deg 0% 0%)', '--foreground': 'hsl(0deg 0% 95%)', '--card': 'hsl(0deg 0% 6%)', '--card-foreground': 'hsl(0deg 0% 95%)',
      '--popover': 'hsl(0deg 0% 6%)', '--popover-foreground': 'hsl(0deg 0% 95%)', '--primary': 'hsl(217deg 92% 68%)', '--primary-foreground': 'hsl(0deg 0% 0%)',
      '--secondary': 'hsl(0deg 0% 10%)', '--secondary-foreground': 'hsl(0deg 0% 92%)', '--muted': 'hsl(0deg 0% 10%)', '--muted-foreground': 'hsl(0deg 0% 60%)',
      '--accent': 'hsl(0deg 0% 14%)', '--accent-foreground': 'hsl(0deg 0% 92%)', '--destructive': 'hsl(0deg 84% 68%)', '--destructive-foreground': 'hsl(0deg 0% 0%)',
      '--border': 'hsl(0deg 0% 16%)', '--input': 'hsl(0deg 0% 14%)', '--ring': 'hsl(217deg 92% 68%)', '--pane': 'hsl(0deg 0% 4%)',
    },
  },
  'one-dark-pro': {
    name: 'One Dark Pro',
    dark: {
      '--background': 'hsl(215deg 12% 15%)', '--foreground': 'hsl(220deg 9% 75%)', '--card': 'hsl(215deg 12% 18%)', '--card-foreground': 'hsl(220deg 9% 75%)',
      '--popover': 'hsl(215deg 12% 18%)', '--popover-foreground': 'hsl(220deg 9% 75%)', '--primary': 'hsl(213deg 84% 66%)', '--primary-foreground': 'hsl(215deg 12% 12%)',
      '--secondary': 'hsl(215deg 11% 20%)', '--secondary-foreground': 'hsl(220deg 9% 75%)', '--muted': 'hsl(216deg 10% 25%)', '--muted-foreground': 'hsl(219deg 8% 62%)',
      '--accent': 'hsl(216deg 10% 26%)', '--accent-foreground': 'hsl(220deg 9% 78%)', '--destructive': 'hsl(355deg 65% 66%)', '--destructive-foreground': 'hsl(215deg 12% 12%)',
      '--border': 'hsl(216deg 10% 24%)', '--input': 'hsl(216deg 10% 25%)', '--ring': 'hsl(213deg 84% 66%)', '--pane': 'hsl(215deg 12% 16%)',
    },
    light: {
      '--background': 'hsl(220deg 9% 98%)', '--foreground': 'hsl(225deg 9% 18%)', '--card': 'hsl(0deg 0% 100%)', '--card-foreground': 'hsl(225deg 9% 18%)',
      '--popover': 'hsl(0deg 0% 100%)', '--popover-foreground': 'hsl(225deg 9% 18%)', '--primary': 'hsl(219deg 89% 57%)', '--primary-foreground': 'hsl(0deg 0% 100%)',
      '--secondary': 'hsl(220deg 13% 94%)', '--secondary-foreground': 'hsl(225deg 9% 18%)', '--muted': 'hsl(220deg 13% 93%)', '--muted-foreground': 'hsl(224deg 7% 44%)',
      '--accent': 'hsl(220deg 13% 90%)', '--accent-foreground': 'hsl(225deg 9% 18%)', '--destructive': 'hsl(4deg 71% 54%)', '--destructive-foreground': 'hsl(0deg 0% 100%)',
      '--border': 'hsl(220deg 13% 88%)', '--input': 'hsl(220deg 13% 89%)', '--ring': 'hsl(219deg 89% 57%)', '--pane': 'hsl(0deg 0% 100%)',
    },
  },
  'tokyo-night': {
    name: 'Tokyo Night',
    dark: {
      '--background': 'hsl(235deg 24% 12%)', '--foreground': 'hsl(230deg 36% 82%)', '--card': 'hsl(233deg 22% 15%)', '--card-foreground': 'hsl(230deg 36% 82%)',
      '--popover': 'hsl(233deg 22% 15%)', '--popover-foreground': 'hsl(230deg 36% 82%)', '--primary': 'hsl(217deg 89% 72%)', '--primary-foreground': 'hsl(235deg 24% 10%)',
      '--secondary': 'hsl(234deg 20% 16%)', '--secondary-foreground': 'hsl(230deg 36% 82%)', '--muted': 'hsl(234deg 26% 24%)', '--muted-foreground': 'hsl(229deg 22% 61%)',
      '--accent': 'hsl(234deg 26% 24%)', '--accent-foreground': 'hsl(230deg 36% 85%)', '--destructive': 'hsl(350deg 89% 68%)', '--destructive-foreground': 'hsl(235deg 24% 10%)',
      '--border': 'hsl(234deg 26% 22%)', '--input': 'hsl(234deg 26% 24%)', '--ring': 'hsl(217deg 89% 72%)', '--pane': 'hsl(233deg 24% 10%)',
    },
    light: {
      '--background': 'hsl(220deg 9% 92%)', '--foreground': 'hsl(222deg 47% 45%)', '--card': 'hsl(220deg 11% 95%)', '--card-foreground': 'hsl(222deg 47% 45%)',
      '--popover': 'hsl(220deg 11% 95%)', '--popover-foreground': 'hsl(222deg 47% 45%)', '--primary': 'hsl(221deg 87% 60%)', '--primary-foreground': 'hsl(0deg 0% 100%)',
      '--secondary': 'hsl(220deg 10% 88%)', '--secondary-foreground': 'hsl(222deg 47% 45%)', '--muted': 'hsl(220deg 10% 88%)', '--muted-foreground': 'hsl(220deg 15% 41%)',
      '--accent': 'hsl(220deg 12% 85%)', '--accent-foreground': 'hsl(222deg 47% 45%)', '--destructive': 'hsl(350deg 89% 60%)', '--destructive-foreground': 'hsl(0deg 0% 100%)',
      '--border': 'hsl(220deg 11% 84%)', '--input': 'hsl(220deg 11% 86%)', '--ring': 'hsl(221deg 87% 60%)', '--pane': 'hsl(220deg 11% 96%)',
    },
  },
  nord: {
    name: 'Nord',
    dark: {
      '--background': 'hsl(220deg 21% 21%)', '--foreground': 'hsl(219deg 28% 88%)', '--card': 'hsl(222deg 21% 24%)', '--card-foreground': 'hsl(219deg 28% 88%)',
      '--popover': 'hsl(222deg 21% 24%)', '--popover-foreground': 'hsl(219deg 28% 88%)', '--primary': 'hsl(193deg 43% 67%)', '--primary-foreground': 'hsl(220deg 21% 16%)',
      '--secondary': 'hsl(221deg 19% 27%)', '--secondary-foreground': 'hsl(219deg 28% 88%)', '--muted': 'hsl(221deg 18% 32%)', '--muted-foreground': 'hsl(220deg 14% 69%)',
      '--accent': 'hsl(221deg 18% 32%)', '--accent-foreground': 'hsl(219deg 28% 90%)', '--destructive': 'hsl(354deg 42% 62%)', '--destructive-foreground': 'hsl(220deg 21% 16%)',
      '--border': 'hsl(221deg 17% 31%)', '--input': 'hsl(221deg 18% 32%)', '--ring': 'hsl(193deg 43% 67%)', '--pane': 'hsl(220deg 21% 23%)',
    },
    light: {
      '--background': 'hsl(219deg 28% 92%)', '--foreground': 'hsl(219deg 28% 20%)', '--card': 'hsl(219deg 28% 95%)', '--card-foreground': 'hsl(219deg 28% 20%)',
      '--popover': 'hsl(219deg 28% 95%)', '--popover-foreground': 'hsl(219deg 28% 20%)', '--primary': 'hsl(213deg 32% 52%)', '--primary-foreground': 'hsl(0deg 0% 100%)',
      '--secondary': 'hsl(219deg 20% 87%)', '--secondary-foreground': 'hsl(219deg 28% 20%)', '--muted': 'hsl(219deg 20% 87%)', '--muted-foreground': 'hsl(219deg 12% 39%)',
      '--accent': 'hsl(219deg 18% 83%)', '--accent-foreground': 'hsl(219deg 28% 20%)', '--destructive': 'hsl(354deg 42% 56%)', '--destructive-foreground': 'hsl(0deg 0% 100%)',
      '--border': 'hsl(219deg 18% 82%)', '--input': 'hsl(219deg 18% 84%)', '--ring': 'hsl(213deg 32% 52%)', '--pane': 'hsl(219deg 28% 96%)',
    },
  },
  gruvbox: {
    name: 'Gruvbox',
    dark: {
      '--background': 'hsl(0deg 0% 16%)', '--foreground': 'hsl(40deg 38% 82%)', '--card': 'hsl(0deg 0% 19%)', '--card-foreground': 'hsl(40deg 38% 82%)',
      '--popover': 'hsl(0deg 0% 19%)', '--popover-foreground': 'hsl(40deg 38% 82%)', '--primary': 'hsl(122deg 25% 60%)', '--primary-foreground': 'hsl(0deg 0% 16%)',
      '--secondary': 'hsl(0deg 0% 21%)', '--secondary-foreground': 'hsl(40deg 38% 82%)', '--muted': 'hsl(0deg 0% 27%)', '--muted-foreground': 'hsl(0deg 12% 61%)',
      '--accent': 'hsl(0deg 0% 27%)', '--accent-foreground': 'hsl(40deg 38% 85%)', '--destructive': 'hsl(5deg 88% 60%)', '--destructive-foreground': 'hsl(0deg 0% 16%)',
      '--border': 'hsl(0deg 0% 26%)', '--input': 'hsl(0deg 0% 27%)', '--ring': 'hsl(122deg 25% 60%)', '--pane': 'hsl(0deg 0% 17%)',
    },
    light: {
      '--background': 'hsl(40deg 46% 90%)', '--foreground': 'hsl(40deg 10% 21%)', '--card': 'hsl(42deg 52% 93%)', '--card-foreground': 'hsl(40deg 10% 21%)',
      '--popover': 'hsl(42deg 52% 93%)', '--popover-foreground': 'hsl(40deg 10% 21%)', '--primary': 'hsl(173deg 48% 32%)', '--primary-foreground': 'hsl(40deg 46% 90%)',
      '--secondary': 'hsl(40deg 22% 85%)', '--secondary-foreground': 'hsl(40deg 10% 21%)', '--muted': 'hsl(40deg 20% 85%)', '--muted-foreground': 'hsl(40deg 8% 36%)',
      '--accent': 'hsl(40deg 22% 82%)', '--accent-foreground': 'hsl(40deg 10% 21%)', '--destructive': 'hsl(0deg 73% 39%)', '--destructive-foreground': 'hsl(40deg 46% 90%)',
      '--border': 'hsl(40deg 18% 80%)', '--input': 'hsl(40deg 18% 82%)', '--ring': 'hsl(173deg 48% 32%)', '--pane': 'hsl(42deg 52% 94%)',
    },
  },
  solarized: {
    name: 'Solarized',
    dark: {
      '--background': 'hsl(196deg 100% 8%)', '--foreground': 'hsl(180deg 28% 69%)', '--card': 'hsl(197deg 100% 10%)', '--card-foreground': 'hsl(180deg 28% 69%)',
      '--popover': 'hsl(197deg 100% 10%)', '--popover-foreground': 'hsl(180deg 28% 69%)', '--primary': 'hsl(21deg 100% 48%)', '--primary-foreground': 'hsl(196deg 100% 8%)',
      '--secondary': 'hsl(197deg 97% 12%)', '--secondary-foreground': 'hsl(180deg 28% 69%)', '--muted': 'hsl(197deg 82% 15%)', '--muted-foreground': 'hsl(181deg 15% 52%)',
      '--accent': 'hsl(197deg 82% 16%)', '--accent-foreground': 'hsl(180deg 28% 72%)', '--destructive': 'hsl(355deg 87% 51%)', '--destructive-foreground': 'hsl(196deg 100% 8%)',
      '--border': 'hsl(198deg 68% 15%)', '--input': 'hsl(197deg 82% 15%)', '--ring': 'hsl(21deg 100% 48%)', '--pane': 'hsl(197deg 100% 9%)',
    },
    light: {
      '--background': 'hsl(44deg 87% 94%)', '--foreground': 'hsl(192deg 81% 14%)', '--card': 'hsl(45deg 62% 88%)', '--card-foreground': 'hsl(192deg 81% 14%)',
      '--popover': 'hsl(45deg 62% 88%)', '--popover-foreground': 'hsl(192deg 81% 14%)', '--primary': 'hsl(205deg 70% 45%)', '--primary-foreground': 'hsl(44deg 87% 94%)',
      '--secondary': 'hsl(44deg 36% 85%)', '--secondary-foreground': 'hsl(192deg 81% 14%)', '--muted': 'hsl(44deg 30% 85%)', '--muted-foreground': 'hsl(194deg 26% 35%)',
      '--accent': 'hsl(44deg 30% 82%)', '--accent-foreground': 'hsl(192deg 81% 14%)', '--destructive': 'hsl(1deg 82% 55%)', '--destructive-foreground': 'hsl(44deg 87% 94%)',
      '--border': 'hsl(44deg 26% 79%)', '--input': 'hsl(44deg 26% 82%)', '--ring': 'hsl(205deg 70% 45%)', '--pane': 'hsl(44deg 87% 96%)',
    },
  },
}

/** ANSI palettes for built-in themes; anything else falls back to the Default palette of its own mode. */
const ANSI: Record<string, Record<ThemeMode, string[]>> = {
  default: {
    dark: ['#0f111a', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#ccd0da', '#464b5d', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#ffffff'],
    light: ['#0f111a', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#ccd0da', '#464b5d', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#ffffff'],
  },
  claude: {
    dark: ['#002831', '#d11c24', '#6cbe6c', '#a57706', '#2176c7', '#c61c6f', '#259286', '#eae3cb', '#006488', '#f5163b', '#51ef84', '#b27e28', '#178ec8', '#e24d8e', '#00b39e', '#fcf4dc'],
    light: ['#25292a', '#f24840', '#629655', '#b68800', '#2075c7', '#797fd4', '#15968d', '#d2d8d9', '#65696a', '#f24840', '#629655', '#b68800', '#2075c7', '#797fd4', '#15968d', '#d2d8d9'],
  },
  catppuccin: {
    dark: ['#45475a', '#f38ba8', '#a6e3a1', '#f9e2af', '#89b4fa', '#f5c2e7', '#94e2d5', '#a6adc8', '#585b70', '#f37799', '#89d88b', '#ebd391', '#74a8fc', '#f2aede', '#6bd7ca', '#bac2de'],
    light: ['#5c5f77', '#d20f39', '#40a02b', '#df8e1d', '#1e66f5', '#ea76cb', '#179299', '#acb0be', '#6c6f85', '#de293e', '#49af3d', '#eea02d', '#456eff', '#fe85d8', '#2d9fa8', '#bcc0cc'],
  },
  dracula: {
    dark: ['#21222c', '#ff5555', '#50fa7b', '#f1fa8c', '#bd93f9', '#ff79c6', '#8be9fd', '#f8f8f2', '#6272a4', '#ff6e6e', '#69ff94', '#ffffa5', '#d6acff', '#ff92df', '#a4ffff', '#ffffff'],
    light: ['#21222c', '#ff5555', '#50fa7b', '#f1fa8c', '#bd93f9', '#ff79c6', '#8be9fd', '#f8f8f2', '#6272a4', '#ff6e6e', '#69ff94', '#ffffa5', '#d6acff', '#ff92df', '#a4ffff', '#ffffff'],
  },
  github: {
    dark: ['#484f58', '#ff7b72', '#3fb950', '#d29922', '#58a6ff', '#bc8cff', '#39c5cf', '#b1bac4', '#6e7681', '#ffa198', '#56d364', '#e3b341', '#79c0ff', '#d2a8ff', '#56d4dd', '#f0f6fc'],
    light: ['#24292f', '#cf222e', '#116329', '#4d2d00', '#0969da', '#8250df', '#1b7c83', '#6e7781', '#57606a', '#a40e26', '#1a7f37', '#633c01', '#218bff', '#a475f9', '#3192aa', '#24292f'],
  },
  vscode: {
    dark: ['#000000', '#cd3131', '#0dbc79', '#e5e510', '#2472c8', '#bc3fbc', '#11a8cd', '#e5e5e5', '#666666', '#f14c4c', '#23d18b', '#f5f543', '#3b8eea', '#d670d6', '#29b8db', '#e5e5e5'],
    light: ['#000000', '#cd3131', '#00bc00', '#949800', '#0451a5', '#bc05bc', '#0598bc', '#555555', '#666666', '#cd3131', '#14ce14', '#b5ba00', '#0451a5', '#bc05bc', '#0598bc', '#a5a5a5'],
  },
  // Green phosphor: the theme's own black background, green foreground and red
  // destructive, with the remaining slots in the same saturated idiom. Its dark
  // and light palettes are identical because the theme's are.
  terminal: {
    dark: ['#000000', '#ff0000', '#00ff41', '#ffff00', '#0000ff', '#ff00ff', '#00ffff', '#00ff41', '#00b315', '#ff5555', '#55ff7d', '#ffff55', '#5555ff', '#ff55ff', '#55ffff', '#ffffff'],
    light: ['#000000', '#ff0000', '#00ff41', '#ffff00', '#0000ff', '#ff00ff', '#00ffff', '#00ff41', '#00b315', '#ff5555', '#55ff7d', '#ffff55', '#5555ff', '#ff55ff', '#55ffff', '#ffffff'],
  },
  // Pure black with the theme's own foreground, primary and destructive.
  amoled: {
    dark: ['#000000', '#f26969', '#7ee787', '#e3b341', '#629cf8', '#bc8cff', '#39c5cf', '#f2f2f2', '#999999', '#ff8b8b', '#56d364', '#f0c674', '#79c0ff', '#d2a8ff', '#56d4dd', '#ffffff'],
    light: ['#000000', '#f26969', '#7ee787', '#e3b341', '#629cf8', '#bc8cff', '#39c5cf', '#f2f2f2', '#999999', '#ff8b8b', '#56d364', '#f0c674', '#79c0ff', '#d2a8ff', '#56d4dd', '#ffffff'],
  },
  'one-dark-pro': {
    dark: ['#21252b', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#abb2bf', '#767676', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#abb2bf'],
    light: ['#000000', '#de3e35', '#3f953a', '#d2b67c', '#2f5af3', '#950095', '#3f953a', '#bbbbbb', '#000000', '#de3e35', '#3f953a', '#d2b67c', '#2f5af3', '#a00095', '#3f953a', '#ffffff'],
  },
  'tokyo-night': {
    dark: ['#15161e', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#a9b1d6', '#414868', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#c0caf5'],
    light: ['#e9e9ed', '#f52a65', '#587539', '#8c6c3e', '#2e7de9', '#9854f1', '#007197', '#6172b0', '#a1a6c5', '#f52a65', '#587539', '#8c6c3e', '#2e7de9', '#9854f1', '#007197', '#3760bf'],
  },
  nord: {
    dark: ['#3b4252', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#88c0d0', '#e5e9f0', '#596377', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#8fbcbb', '#eceff4'],
    light: ['#3b4252', '#bf616a', '#96b17f', '#c5a565', '#81a1c1', '#b48ead', '#7bb3c3', '#a5abb6', '#4c566a', '#bf616a', '#96b17f', '#c5a565', '#81a1c1', '#b48ead', '#82afae', '#eceff4'],
  },
  gruvbox: {
    dark: ['#282828', '#cc241d', '#98971a', '#d79921', '#458588', '#b16286', '#689d6a', '#a89984', '#928374', '#fb4934', '#b8bb26', '#fabd2f', '#83a598', '#d3869b', '#8ec07c', '#ebdbb2'],
    light: ['#fbf1c7', '#cc241d', '#98971a', '#d79921', '#458588', '#b16286', '#689d6a', '#7c6f64', '#928374', '#9d0006', '#79740e', '#b57614', '#076678', '#8f3f71', '#427b58', '#3c3836'],
  },
  solarized: {
    dark: ['#002831', '#d11c24', '#6cbe6c', '#a57706', '#2176c7', '#c61c6f', '#259286', '#eae3cb', '#006488', '#f5163b', '#51ef84', '#b27e28', '#178ec8', '#e24d8e', '#00b39e', '#fcf4dc'],
    light: ['#25292a', '#f24840', '#629655', '#b68800', '#2075c7', '#797fd4', '#15968d', '#d2d8d9', '#65696a', '#f24840', '#629655', '#b68800', '#2075c7', '#797fd4', '#15968d', '#d2d8d9'],
  },
}

const DEFAULT_ANSI_ID = 'default'

/** Shadcn-style variables → the semantic keys of the new format. */
function fromVars(v: Record<string, string>): Record<string, string> {
  return {
    canvas: v['--background'],
    text: v['--foreground'],
    surface: v['--popover'],
    surfaceRaised: v['--card'],
    chrome: v['--secondary'],
    secondary: v['--muted'],
    secondaryForeground: v['--secondary-foreground'],
    textMuted: v['--muted-foreground'],
    muted: v['--accent'],
    mutedForeground: v['--accent-foreground'],
    accent: v['--primary'],
    accentForeground: v['--primary-foreground'],
    error: v['--destructive'],
    errorForeground: v['--destructive-foreground'],
    border: v['--border'],
    input: v['--input'],
    focus: v['--ring'],
    pane: v['--pane'],
    terminalBackground: v['--pane'],
    terminalForeground: v['--foreground'],
    terminalCursor: v['--ring'],
  }
}

export const builtinThemes: ThemeDefinition[] = Object.entries(PALETTES).flatMap(([id, p]) =>
  (['dark', 'light'] as const).map(mode => ({
    version: 1,
    id,
    name: p.name,
    appearance: mode,
    colors: { ...EXTRA[mode], ...fromVars(p[mode]) },
    ansi: ANSI[id]?.[mode],
  })),
)

export function defaultTheme(mode: ThemeMode): ThemeDefinition {
  return builtinThemes.find(t => t.id === DEFAULT_THEME_ID && t.appearance === mode)!
}

/** Every theme entry: built-ins first, then the user's imported ones. */
export function allThemes(custom: ThemeDefinition[] = []): ThemeDefinition[] {
  return [...builtinThemes, ...custom]
}

/** Themes to offer for picking: one per id, built-ins first. */
export function themeChoices(custom: ThemeDefinition[] = []): { id: string; name: string; custom: boolean }[] {
  const builtinIds = new Set(builtinThemes.map(t => t.id))
  const out: { id: string; name: string; custom: boolean }[] = []
  for (const t of [...builtinThemes, ...custom]) {
    if (out.some(o => o.id === t.id)) continue
    out.push({ id: t.id, name: t.name, custom: !builtinIds.has(t.id) })
  }
  return out
}

export function findThemes(id: string, custom: ThemeDefinition[] = []): ThemeDefinition[] {
  return allThemes(custom).filter(t => t.id === id)
}

/** The entry for `id` in `mode`, else its only entry (a theme pinned to one mode), else the default. */
export function themeForMode(id: string, mode: ThemeMode, custom: ThemeDefinition[] = []): ThemeDefinition {
  const entries = findThemes(id, custom)
  return entries.find(t => (t.appearance ?? mode) === mode) ?? entries[0] ?? defaultTheme(mode)
}

/**
 * The CSS custom properties a theme sets. Every key resolves, because partial
 * themes are filled from the default palette of their mode, so switching to a
 * sparse theme never leaves a variable undefined.
 */
export function resolveThemeVars(theme: ThemeDefinition): Record<string, string> {
  const colors = { ...defaultTheme(theme.appearance ?? 'dark').colors, ...theme.colors }
  const vars: Record<string, string> = {}
  for (const [key, value] of Object.entries(colors)) {
    for (const target of THEME_TOKENS[key] ?? []) vars[target] = value
  }
  // A theme without its own pane color takes the card surface. Check the raw
  // theme, not the merged colors, so a partial theme still gets the fallback.
  if (!('pane' in theme.colors)) vars['--pane'] = vars['--card']
  vars['--card-foreground'] = colors.text
  vars['--popover-foreground'] = colors.text
  vars['--term-cursor-text'] = vars['--term-background']
  vars['--term-selection-foreground'] = vars['--term-foreground']
  vars['--term-scrollbar-hover'] ??= vars['--term-scrollbar']
    ; (theme.ansi ?? ANSI[DEFAULT_ANSI_ID][theme.appearance ?? 'dark']).forEach((c, i) => { vars[`--term-ansi-${i}`] = c })
  return vars
}

/**
 * Theme variables with the user's per-variable color overrides on top. This is
 * what the document root and every pane receive.
 */
export function themeVariables(theme: ThemeDefinition, overrides: Record<string, string> = {}): Record<string, string> {
  const vars = resolveThemeVars(theme)
  for (const [key, value] of Object.entries(overrides)) {
    // `--border` styles every border in the app; pane borders are configured
    // per pane (see the tiling theme), so it is never an override here.
    if (key.startsWith('--') && key !== '--border' && value) vars[key] = value
  }
  return vars
}

/** Names the last `applyTheme` wrote, so the next one clears only its own. */
let appliedVars: string[] = []

/**
 * The pane background flattened to an opaque color. A translucent `--pane`
 * would otherwise composite over whatever sits behind the pane and read far
 * darker than the theme's own pane color, so `bg-pane` paints this instead.
 *
 * Two steps because neither API alone is enough: `getComputedStyle` resolves
 * `var()` but keeps modern syntax (`oklch()`, `color-mix()`), and a canvas
 * understands those but cannot read custom properties.
 */
function opaquePaneColor(): string | null {
  if (typeof document === 'undefined' || !document.body) return null
  const root = document.documentElement
  const raw = getComputedStyle(root).getPropertyValue('--pane').trim()
  // An unset or unusable `--pane` would leave the probe's `color` invalid, and
  // the computed value would then inherit and read as black.
  if (!raw || !isThemeColor(raw)) return null
  const probe = document.createElement('div')
  probe.style.color = 'var(--pane)'
  document.body.appendChild(probe)
  const computed = getComputedStyle(probe).color
  probe.remove()
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = UNPARSEABLE
  ctx.fillStyle = computed
  if (ctx.fillStyle === UNPARSEABLE) return null
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
  return a === 0 ? null : `rgb(${r} ${g} ${b})`
}

/** Sentinel for "the canvas could not parse this color". */
const UNPARSEABLE = '#010203'

/** Apply a theme to the document root and return the variables it set. */
export function applyTheme(theme: ThemeDefinition, overrides: Record<string, string> = {}): Record<string, string> {
  const vars = themeVariables(theme, overrides)
  const root = document.documentElement
  // Clear what the previous theme set, so nothing stale leaks through. Only
  // names this function wrote are removed: the root also carries unrelated
  // inline custom properties (`--app-zoom`), which must survive a theme change.
  for (const name of appliedVars) {
    if (!(name in vars)) root.style.removeProperty(name)
  }
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)
  // Derived after the variables are on the root, so `--pane` can reference them.
  const opaque = opaquePaneColor()
  if (opaque) vars['--pane-opaque'] = opaque
  else root.style.removeProperty('--pane-opaque')
  appliedVars = Object.keys(vars)
  return vars
}

/**
 * The dialog footer is app chrome, not a theme surface: an imported theme's
 * extra CSS must not paint it. Appended after the theme's own rules in the
 * same stylesheet, so it outranks a theme `!important` of equal specificity.
 */
const FOOTER_TRANSPARENT = "[data-slot='dialog-footer']{background:transparent !important}"

/** Inject the theme's extra CSS into a single style element; removed when the theme has none. */
export function applyThemeCss(css?: string): void {
  let el = document.getElementById('theme-css')
  if (!css) { el?.remove(); return }
  if (!el) {
    el = document.createElement('style')
    el.id = 'theme-css'
    document.head.appendChild(el)
  }
  el.textContent = `${css}\n${FOOTER_TRANSPARENT}`
}

const SVG_ANIMATION = /<(?:animate|animateTransform|animateMotion|animateColor|set)\b[^>]*?\/?>|<\/(?:animate|animateTransform|animateMotion|animateColor|set)>/gi

function utf8ToBase64(text: string): string {
  let binary = ''
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/**
 * An animated SVG background (SMIL on a filter, e.g. feTurbulence) re-rasterizes
 * its whole layer every frame, which stalls the compositor. Themes are static
 * by design, so drop the animation elements from embedded SVGs.
 */
function stripSvgAnimations(css: string): string {
  return css.replace(/url\((["'])(data:image\/svg\+xml[;,][\s\S]*?)\1\)/g, (whole, _quote, uri) => {
    const body = uri.replace(/^data:image\/svg\+xml[;,]/, '')
    const base64 = body.startsWith('base64,')
    const data = base64 ? body.slice('base64,'.length) : body
    let svg: string
    try {
      svg = base64 ? new TextDecoder().decode(Uint8Array.from(atob(data), c => c.charCodeAt(0))) : decodeURIComponent(data)
    } catch { return whole }
    const stripped = svg.replace(SVG_ANIMATION, '')
    if (stripped === svg) return whole
    return base64
      ? `url("data:image/svg+xml;base64,${utf8ToBase64(stripped)}")`
      : `url("data:image/svg+xml,${encodeURIComponent(stripped)}")`
  })
}

/**
 * Cap on a theme's extra CSS. The blob is stored in the config file and
 * rewritten into a `<style>` element on every theme apply, so one import must
 * not be able to bloat either without bound.
 */
export const MAX_THEME_CSS = 64 * 1024

/**
 * Substitute a literal color for every balanced `var()` call, so `CSS.supports`
 * can judge what remains. Callers check bracket balance first.
 */
function stubVarCalls(value: string): string {
  let out = ''
  for (let i = 0; i < value.length; i++) {
    if (!value.startsWith('var(', i)) { out += value[i]; continue }
    let depth = 0
    let end = i + 3
    for (; end < value.length; end++) {
      if (value[end] === '(') depth++
      else if (value[end] === ')' && --depth === 0) break
    }
    out += 'red'
    i = end
  }
  return out
}

/** `CSS.supports` accepts an unclosed function at end of input (`rgb(1,2,3`), so check first. */
function hasBalancedParens(value: string): boolean {
  let depth = 0
  for (const ch of value) {
    if (ch === '(') depth++
    else if (ch === ')' && --depth < 0) return false
  }
  return depth === 0
}

/**
 * Whether a theme color value is usable. A literal color is judged by
 * `CSS.supports`. An expression reading other custom properties cannot be: a
 * declaration containing `var()` parses as valid whatever trails it, so
 * `CSS.supports` answers true for `var(--x) garbage` and `var(--x){}` alike.
 * Those are checked by rejecting anything that could end the declaration or
 * open a comment, then stubbing each `var()` call with a literal color and
 * judging the remainder.
 */
function isThemeColor(value: string): boolean {
  if (/[;{}]|\/\*|\*\//.test(value)) return false
  if (!hasBalancedParens(value)) return false
  if (!value.includes('var(')) return CSS.supports('color', value)
  return CSS.supports('color', stubVarCalls(value))
}

/** Parse and validate a theme JSON file. Throws an Error with a readable message. */
export function parseThemeJson(text: string): ThemeDefinition {
  let parsed: unknown
  try { parsed = JSON.parse(text) } catch { throw new Error('That file is not valid JSON.') }
  return normalizeTheme(parsed)
}

export function normalizeTheme(input: unknown): ThemeDefinition {
  const t = input as Partial<ThemeDefinition> | null
  if (!t || typeof t !== 'object' || Array.isArray(t)) throw new Error('Expected a theme object.')
  if (t.version !== undefined && t.version !== 1) {
    throw new Error(`Unsupported theme version ${String(t.version)}. This build reads version 1.`)
  }
  if (typeof t.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(t.id)) {
    throw new Error('Theme needs a lowercase id like "orange-space".')
  }
  if (typeof t.name !== 'string' || !t.name.trim()) throw new Error('Theme needs a name.')
  if (!t.colors || typeof t.colors !== 'object' || Array.isArray(t.colors)) throw new Error('Theme needs a colors object.')

  const colors: Record<string, string> = {}
  let unknown = 0
  for (const [key, value] of Object.entries(t.colors)) {
    if (!(key in THEME_TOKENS)) { unknown++; continue }
    if (typeof value !== 'string' || !value.trim()) continue
    if (!isThemeColor(value.trim())) throw new Error(`"${key}" is not a valid CSS color: ${value}`)
    colors[key] = value.trim()
  }
  if (Object.keys(colors).length === 0) {
    throw new Error(unknown > 0 ? 'Theme has no recognized color keys.' : 'Theme has no colors.')
  }

  const out: ThemeDefinition = { version: 1, id: t.id, name: t.name.trim(), colors }
  if (t.appearance === 'dark' || t.appearance === 'light') out.appearance = t.appearance

  if (t.ansi !== undefined) {
    if (!Array.isArray(t.ansi)) throw new Error('Theme "ansi" must be an array of 16 colors.')
    if (t.ansi.length !== 16) throw new Error(`Theme "ansi" needs exactly 16 colors, found ${t.ansi.length}.`)
    out.ansi = t.ansi.map((c, i) => {
      // The terminal paints ANSI entries into a canvas, which cannot resolve
      // var(), so these have to be literal colors.
      if (typeof c !== 'string' || !c.trim()) throw new Error(`"ansi[${i}]" is not a color.`)
      if (!CSS.supports('color', c.trim())) throw new Error(`"ansi[${i}]" is not a valid CSS color: ${c}`)
      return c.trim()
    })
  }

  if (typeof t.css === 'string' && t.css.trim()) {
    if (t.css.length > MAX_THEME_CSS) {
      throw new Error(`Theme "css" is ${t.css.length} characters; the limit is ${MAX_THEME_CSS}.`)
    }
    out.css = stripSvgAnimations(t.css.trim())
  }
  return out
}

export function themeToJson(theme: ThemeDefinition): string {
  return JSON.stringify(theme, null, 2)
}
