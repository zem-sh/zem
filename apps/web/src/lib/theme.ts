/**
 * App color system. A theme is one JSON file:
 *
 *   { version, id, name, appearance?, colors: { canvas: "...", ... }, ansi?, css? }
 *
 * `colors` maps semantic keys (see THEME_TOKENS) to any CSS color. Each key
 * feeds the CSS custom properties the UI and every pane already consume, so
 * one file themes the whole app. Keys a theme omits fall back to the built-in
 * default palette for its mode, so a theme may be partial. `appearance` pins
 * the theme to dark or light; without it the same colors serve both modes.
 * `ansi` is an optional 16-entry terminal palette. `css` is arbitrary extra
 * CSS injected once into the document, for what a color map cannot reach.
 *
 * Imported T3 Code themes use a wider role set (`toolbar`, `messageAction`,
 * …). Those files are converted into Zem's keys on read. `canvas` paints the
 * workspace (`--background`) and `sidebar` paints the sidebar (`--sidebar`).
 * Built-in palettes keep applying through THEME_TOKENS unchanged.
 */

export interface ThemeDefinition {
  version: 1
  id: string
  name: string
  appearance?: 'dark' | 'light'
  colors: Record<string, string>
  variants?: Partial<Record<'dark' | 'light', Record<string, string>>>
  ansi?: string[]
  css?: string
}

export type ThemeMode = 'dark' | 'light'

/** Semantic color keys → the CSS custom properties each one feeds. */
export const THEME_TOKENS: Record<string, string[]> = {
  canvas: ['--background'],
  sidebar: ['--sidebar'],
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

/** Extra T3 roles that Zem does not store as native keys. Presence marks a T3 file. */
const T3_ONLY_ROLES = [
  'toolbar',
  'messageAction',
  'accentSurface',
  'surfaceOverlay',
  'codeBackground',
  'placeholder',
  'iconMuted',
  'toolbarForeground',
  'sidebarForeground',
] as const

const T3_COLOR_ROLES = new Set<string>([
  ...Object.keys(THEME_TOKENS),
  ...T3_ONLY_ROLES,
  'toolbarBorder',
  'toolbarControl',
  'toolbarControlForeground',
  'toolbarControlHover',
  'sidebarMutedForeground',
  'sidebarControlSurface',
  'sidebarRowHover',
  'sidebarRowActive',
  'sidebarRowSelected',
  'sidebarBorder',
  'secondaryLabel',
  'messageSurface',
  'messageForeground',
  'messageActionForeground',
  'messageActionHover',
  'codeForeground',
  'searchMatchBackground',
  'searchMatchForeground',
  'searchMatchActiveBackground',
  'searchMatchActiveForeground',
  'accentSurfaceForeground',
])

function isT3Colors(colors: Record<string, string>): boolean {
  return T3_ONLY_ROLES.some(role => role in colors)
}

function pickColor(...values: Array<string | undefined>): string | undefined {
  return values.find(value => !!value)
}

/** Map a T3 role set onto Zem's semantic keys. */
function convertT3Colors(colors: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  const set = (key: string, ...values: Array<string | undefined>) => {
    const value = pickColor(...values)
    if (value) out[key] = value
  }
  set('canvas', colors.canvas, colors.chrome, colors.toolbar)
  set('sidebar', colors.sidebar, colors.canvas)
  set('chrome', colors.secondary, colors.chrome, colors.toolbar, colors.canvas)
  set('surface', colors.surfaceOverlay, colors.surface)
  set('surfaceRaised', colors.surface, colors.surfaceRaised, colors.messageSurface)
  set('pane', colors.surface, colors.pane)
  set('text', colors.text, colors.sidebarForeground)
  set('textMuted', colors.textMuted, colors.mutedForeground)
  set('border', colors.border, colors.sidebarBorder, colors.toolbarBorder)
  set('input', colors.input)
  set('focus', colors.focus, colors.accent)
  set('accent', colors.accent, colors.messageAction)
  set('accentForeground', colors.accentForeground, colors.messageActionForeground)
  set('secondary', colors.muted, colors.secondary)
  set('secondaryForeground', colors.secondaryForeground, colors.text)
  set('muted', colors.accentSurface, colors.sidebarRowSelected, colors.muted)
  set('mutedForeground', colors.accentSurfaceForeground, colors.mutedForeground, colors.text)
  set('error', colors.error)
  set('errorForeground', colors.errorForeground)
  set('errorSurface', colors.errorSurface)
  set('warning', colors.warning)
  set('warningForeground', colors.warningForeground)
  set('warningSurface', colors.warningSurface)
  set('update', colors.update)
  set('updateForeground', colors.updateForeground)
  set('updateSurface', colors.updateSurface)
  set('terminalBackground', colors.terminalBackground, colors.codeBackground, colors.pane)
  set('terminalForeground', colors.terminalForeground, colors.codeForeground, colors.text)
  set('terminalCursor', colors.terminalCursor, colors.accent)
  set('terminalSelection', colors.terminalSelection)
  set('terminalScrollbar', colors.terminalScrollbar)
  set('terminalScrollbarHover', colors.terminalScrollbarHover)
  return out
}

function appThemeVars(colors: Record<string, string>): Record<string, string> {
  const vars: Record<string, string> = {}
  for (const [role, value] of Object.entries(colors)) {
    const kebab = role.replace(/[A-Z]/g, ch => `-${ch.toLowerCase()}`)
    vars[`--app-theme-${kebab}`] = value
  }
  return vars
}

export const DEFAULT_THEME_ID = 'default'

const mix = (color: string, pct: number) => `color-mix(in oklab, ${color} ${pct}%, transparent)`

/** The same colour at a given alpha (0–1), for translucent desktop windows. */
export const withAlpha = (color: string, alpha: number) => mix(color, Math.round(alpha * 100))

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

/**
 * Built-in palettes. Every theme is laid out on one structure, so switching
 * themes changes the colours without moving the surfaces:
 *
 *   surfaces, ascending lightness in both modes
 *     sidebar <= background <= popover <= card <= pane
 *   overlays, dark (above the pane)     border <= muted <= accent <= input
 *   overlays, light (below the canvas)  input <= accent <= muted <= border
 *
 * Each theme keeps its own palette: the values are the official ones for
 * Catppuccin, Dracula, GitHub Primer, VS Code, One Dark Pro, Tokyo Night,
 * Nord, Gruvbox and Solarized, and Default's light half is the macOS aqua
 * palette. Where a palette repeats a colour, the repeat is nudged apart by the
 * smallest step Default itself uses, so hover, border and input states stay
 * tellable apart. A text or accent colour that would be unreadable on its own
 * surface is moved along its own hue just far enough to clear 4.5:1 (text) or
 * 3:1 (accent and error). Dracula, Nord and One Dark Pro have no light palette
 * of their own, so theirs is derived from their dark one.
 */
const PALETTES: Record<string, { name: string; dark: Record<string, string>; light: Record<string, string> }> = {
  default: {
    name: 'Default',
    dark:
    {
      '--background': '#0a0a0a', '--sidebar': '#000000', '--foreground': '#ffffff', '--card': '#121212', '--card-foreground': '#ffffff',
      '--popover': '#0e0e0e', '--popover-foreground': '#ffffff', '--primary': '#0173e4', '--primary-foreground': '#ffffff',
      '--secondary': '#242424', '--secondary-foreground': '#fafafa', '--muted': '#242424', '--muted-foreground': '#9b9b9b',
      '--accent': '#262626', '--accent-foreground': '#9a9a9a', '--destructive': '#ff6865', '--destructive-foreground': '#fafafa',
      '--border': '#1d1d1d', '--input': 'hsl(0deg 0% 100% / 15%)', '--ring': '#737373', '--pane': '#171717',
    },
    light:
    {
      '--background': 'hsl(240, 5%, 96%)', '--sidebar': 'hsl(179, 0%, 93%)', '--foreground': '#262626', '--card': 'hsl(180, 100%, 100%)', '--card-foreground': '#262626',
      '--popover': '#ffffff', '--popover-foreground': '#262626', '--primary': '#007aff', '--primary-foreground': '#ffffff',
      '--secondary': 'hsl(0, 0%, 95%)', '--secondary-foreground': '#262626', '--muted': 'hsl(0, 0%, 95%)', '--muted-foreground': '#717171',
      '--accent': '#dcdcdc', '--accent-foreground': '#000000', '--destructive': '#ff383c', '--destructive-foreground': '#ffffff',
      '--border': 'hsl(0, 0%, 85%)', '--input': 'rgb(207, 206, 206)', '--ring': '#0067f4', '--pane': 'hsl(180, 100%, 100%)',
    },
  },
  claude: {
    name: 'Claude',
    dark:
    {
      '--background': '#1e1c1a', '--sidebar': '#171614', '--foreground': '#e3e0dd', '--card': '#272523', '--card-foreground': '#e3e0dd',
      '--popover': '#262422', '--popover-foreground': '#e3e0dd', '--primary': '#cb6f4d', '--primary-foreground': '#ffffff',
      '--secondary': '#2d2b2a', '--secondary-foreground': '#d5d1cd', '--muted': '#2d2b2a', '--muted-foreground': '#928c87',
      '--accent': '#363330', '--accent-foreground': '#cbc7c2', '--destructive': '#d74242', '--destructive-foreground': '#ffffff',
      '--border': '#2a2927', '--input': '#3a3836', '--ring': '#cb6f4d', '--pane': '#2a2725',
    },
    light:
    {
      '--background': '#f8f8f6', '--sidebar': '#ebebeb', '--foreground': '#231f1a', '--card': '#ffffff', '--card-foreground': '#231f1a',
      '--popover': '#ffffff', '--popover-foreground': '#231f1a', '--primary': '#c26847', '--primary-foreground': '#ffffff',
      '--secondary': '#ecebe9', '--secondary-foreground': '#464039', '--muted': '#ecebe9', '--muted-foreground': '#736e68',
      '--accent': '#e5e2e0', '--accent-foreground': '#38332e', '--destructive': '#dc2828', '--destructive-foreground': '#ffffff',
      '--border': '#e7e7e7', '--input': 'hsla(38, 10.88%, 73.63%)', '--ring': '#c26847', '--pane': '#ffffff',
    },
  },
  catppuccin: {
    name: 'Catppuccin',
    dark:
    {
      '--background': '#181825', '--sidebar': '#11111b', '--foreground': '#cdd6f4', '--card': '#1f1f30', '--card-foreground': '#cdd6f4',
      '--popover': '#1e1e2e', '--popover-foreground': '#cdd6f4', '--primary': '#cba6f7', '--primary-foreground': '#11111b',
      '--secondary': '#47495c', '--secondary-foreground': '#cdd6f4', '--muted': '#47495c', '--muted-foreground': '#a6adc8',
      '--accent': '#585b70', '--accent-foreground': '#cdd6f4', '--destructive': '#f38ba8', '--destructive-foreground': '#11111b',
      '--border': '#2d2e38', '--input': '#5a5d72', '--ring': '#cba6f7', '--pane': '#313244',
    },
    light:
    {
      '--background': '#eff1f5', '--sidebar': '#e6e9ef', '--foreground': '#4c4f69', '--card': '#f3f5f9', '--card-foreground': '#4c4f69',
      '--popover': '#f1f3f7', '--popover-foreground': '#4c4f69', '--primary': '#8839ef', '--primary-foreground': '#ffffff',
      '--secondary': '#ced2dc', '--secondary-foreground': '#4c4f69', '--muted': '#ced2dc', '--muted-foreground': '#65687e',
      '--accent': '#ccd0da', '--accent-foreground': '#4c4f69', '--destructive': '#d20f39', '--destructive-foreground': '#eff1f5',
      '--border': '#dce0e8', '--input': '#bcc0cc', '--ring': '#8839ef', '--pane': '#f5f7fb',
    },
  },
  dracula: {
    name: 'Dracula',
    dark:
    {
      '--background': '#21222c', '--sidebar': '#191a21', '--foreground': '#f8f8f2', '--card': '#292b38', '--card-foreground': '#f8f8f2',
      '--popover': '#282a36', '--popover-foreground': '#f8f8f2', '--primary': '#bd93f9', '--primary-foreground': '#191a21',
      '--secondary': '#444652', '--secondary-foreground': '#f8f8f2', '--muted': '#444652', '--muted-foreground': '#7081b4',
      '--accent': '#44475a', '--accent-foreground': '#f8f8f2', '--destructive': '#ff5555', '--destructive-foreground': '#191a21',
      '--border': '#424450', '--input': '#46495c', '--ring': '#815cd6', '--pane': '#343746',
    },
    light:
    {
      '--background': '#f7f8ff', '--sidebar': '#f5f6fb', '--foreground': '#191a21', '--card': '#ffffff', '--card-foreground': '#191a21',
      '--popover': '#fdffff', '--popover-foreground': '#191a21', '--primary': '#9268ca', '--primary-foreground': '#ffffff',
      '--secondary': 'hsl(240, 25%, 97%)', '--secondary-foreground': '#191a21', '--muted': 'hsl(240, 25%, 97%)', '--muted-foreground': '#5c6375',
      '--accent': '#dbdde9', '--accent-foreground': '#191a21', '--destructive': '#da2e36', '--destructive-foreground': '#ffffff',
      '--border': '#e6e8ef', '--input': '#d9dbe7', '--ring': '#9268ca', '--pane': '#ffffff',
    },
  },
  github: {
    name: 'GitHub',
    dark:
    {
      '--background': '#0d1117', '--sidebar': '#010409', '--foreground': '#f0f6fc', '--card': '#161c24', '--card-foreground': '#f0f6fc',
      '--popover': '#151b23', '--popover-foreground': '#f0f6fc', '--primary': '#4493f8', '--primary-foreground': '#ffffff',
      '--secondary': 'hsl(212, 16%, 17%)', '--secondary-foreground': '#f0f6fc', '--muted': 'hsl(212, 16%, 17%)', '--muted-foreground': '#9198a1',
      '--accent': '#404750', '--accent-foreground': '#f0f6fc', '--destructive': '#f85149', '--destructive-foreground': '#010409',
      '--border': '#26292d', '--input': '#424952', '--ring': '#4493f8', '--pane': '#181e26',
    },
    light:
    {
      '--background': '#f1f2f2', '--sidebar': '#e1e7ec', '--foreground': '#1f2328', '--card': '#ffffff', '--card-foreground': '#1f2328',
      '--popover': '#ffffff', '--popover-foreground': '#1f2328', '--primary': '#0969da', '--primary-foreground': '#ffffff',
      '--secondary': 'hsl(212, 38%, 96%)', '--secondary-foreground': '#1f2328', '--muted': 'hsl(212, 38%, 96%)', '--muted-foreground': '#59636e',
      '--accent': '#d1d9e0', '--accent-foreground': '#1f2328', '--destructive': '#d1242f', '--destructive-foreground': '#ffffff',
      '--border': '#d5dde4', '--input': 'hsl(208, 40.22%, 85.78%)', '--ring': '#0969da', '--pane': '#ffffff',
    },
  },
  vscode: {
    name: 'VS Code',
    dark:
    {
      '--background': '#191919', '--sidebar': '#181818', '--foreground': '#cccccc', '--card': '#202020', '--card-foreground': '#cccccc',
      '--popover': '#1f1f1f', '--popover-foreground': '#cccccc', '--primary': '#0078d4', '--primary-foreground': '#ffffff',
      '--secondary': '#313131', '--secondary-foreground': '#cccccc', '--muted': '#313131', '--muted-foreground': '#9d9d9d',
      '--accent': '#333333', '--accent-foreground': '#cccccc', '--destructive': '#f85149', '--destructive-foreground': '#ffffff',
      '--border': '#2b2b2b', '--input': '#3c3c3c', '--ring': '#0078d4', '--pane': '#222222',
    },
    light:
    {
      '--background': '#f1f4f9', '--sidebar': '#f2f2f2', '--foreground': '#3b3b3b', '--card': '#ffffff', '--card-foreground': '#3b3b3b',
      '--popover': '#fafafa', '--popover-foreground': '#3b3b3b', '--primary': '#005fb8', '--primary-foreground': '#ffffff',
      '--secondary': 'hsl(0, 0%, 94%)', '--secondary-foreground': '#3b3b3b', '--muted': 'hsl(0, 0%, 94%)', '--muted-foreground': '#616161',
      '--accent': '#d3d3d3', '--accent-foreground': '#000000', '--destructive': '#f75048', '--destructive-foreground': '#ffffff',
      '--border': '#e7e7e7', '--input': '#cecece', '--ring': '#005fb8', '--pane': '#ffffff',
    },
  },
  'one-dark-pro': {
    name: 'One Dark Pro',
    dark:
    {
      '--background': '#1d1f23', '--sidebar': '#181a1f', '--foreground': '#abb2bf', '--card': '#22262c', '--card-foreground': '#abb2bf',
      '--popover': '#21252b', '--popover-foreground': '#abb2bf', '--primary': '#61afef', '--primary-foreground': '#181a1f',
      '--secondary': '#2d323d', '--secondary-foreground': '#abb2bf', '--muted': '#2d323d', '--muted-foreground': '#7f848e',
      '--accent': '#3b4048', '--accent-foreground': '#abb2bf', '--destructive': '#e06c75', '--destructive-foreground': '#181a1f',
      '--border': '#2c313a', '--input': '#3e4452', '--ring': '#61afef', '--pane': '#282c34',
    },
    light:
    {
      '--background': '#f7f8fb', '--sidebar': '#f5f6fa', '--foreground': '#181a1f', '--card': '#ffffff', '--card-foreground': '#181a1f',
      '--popover': '#fdffff', '--popover-foreground': '#181a1f', '--primary': '#3887c4', '--primary-foreground': '#ffffff',
      '--secondary': '#e3e6ed', '--secondary-foreground': '#181a1f', '--muted': '#e3e6ed', '--muted-foreground': '#616368',
      '--accent': '#dbdee3', '--accent-foreground': '#181a1f', '--destructive': '#c1505b', '--destructive-foreground': '#ffffff',
      '--border': '#e5e8ee', '--input': '#d8dce5', '--ring': '#3887c4', '--pane': '#ffffff',
    },
  },
  'tokyo-night': {
    name: 'Tokyo Night',
    dark:
    {
      '--background': '#13131a', '--sidebar': '#101014', '--foreground': '#a9b1d6', '--card': '#17171f', '--card-foreground': '#a9b1d6',
      '--popover': '#16161e', '--popover-foreground': '#a9b1d6', '--primary': '#7aa2f7', '--primary-foreground': '#101014',
      '--secondary': '#202330', '--secondary-foreground': '#a9b1d6', '--muted': '#202330', '--muted-foreground': '#787c99',
      '--accent': '#232433', '--accent-foreground': '#a9b1d6', '--destructive': '#f7768e', '--destructive-foreground': '#101014',
      '--border': '#1e202e', '--input': '#363b54', '--ring': '#7aa2f7', '--pane': '#1a1b26',
    },
    light:
    {
      '--background': '#dadce3', '--sidebar': '#d6d8df', '--foreground': '#343b59', '--card': '#e1e2e8', '--card-foreground': '#343b59',
      '--popover': '#dcdee3', '--popover-foreground': '#343b59', '--primary': '#2959aa', '--primary-foreground': '#ffffff',
      '--secondary': 'hsl(225, 16%, 87%)', '--secondary-foreground': '#363c4d', '--muted': 'hsl(225, 16%, 87%)', '--muted-foreground': '#5c5e6c',
      '--accent': '#c2c3c8', '--accent-foreground': '#343b59', '--destructive': '#bd4040', '--destructive-foreground': '#ffffff',
      '--border': '#d0d4e3', '--input': '#bdc1cf', '--ring': '#2959aa', '--pane': '#e6e7ed',
    },
  },
  nord: {
    name: 'Nord',
    dark:
    {
      '--background': '#3b4252', '--sidebar': '#2e3440', '--foreground': '#d8dee9', '--card': '#434c5e', '--card-foreground': '#d8dee9',
      '--popover': '#3d4454', '--popover-foreground': '#d8dee9', '--primary': '#88c0d0', '--primary-foreground': '#2e3440',
      '--secondary': '#4e586c', '--secondary-foreground': '#e5e9f0', '--muted': '#4e586c', '--muted-foreground': '#959ca8',
      '--accent': '#4f596d', '--accent-foreground': '#eceff4', '--destructive': '#de7c84', '--destructive-foreground': '#2e3440',
      '--border': '#4c566a', '--input': '#515b6f', '--ring': '#88c0d0', '--pane': '#454e60',
    },
    light:
    {
      '--background': 'hsl(240, 16%, 99%)', '--sidebar': 'hsl(240, 32.77%, 96.28%)', '--foreground': '#2e3440', '--card': '#fcffff', '--card-foreground': '#2e3440',
      '--popover': '#fbffff', '--popover-foreground': '#2e3440', '--primary': '#548a9a', '--primary-foreground': '#ffffff',
      '--secondary': '#e0e6f2', '--secondary-foreground': '#2e3440', '--muted': '#e0e6f2', '--muted-foreground': '#606369',
      '--accent': '#d8deea', '--accent-foreground': '#2e3440', '--destructive': '#b65963', '--destructive-foreground': '#ffffff',
      '--border': '#c2c7db', '--input': '#d6dce8', '--ring': '#548a9a', '--pane': '#feffff',
    },
  },
  gruvbox: {
    name: 'Gruvbox',
    dark:
    {
      '--background': '#282828', '--sidebar': '#1d2021', '--foreground': '#ebdbb2', '--card': '#3c3836', '--card-foreground': '#ebdbb2',
      '--popover': '#32302f', '--popover-foreground': '#ebdbb2', '--primary': '#8ec07c', '--primary-foreground': '#1d2021',
      '--secondary': '#524b47', '--secondary-foreground': '#ebdbb2', '--muted': '#524b47', '--muted-foreground': '#a89984',
      '--accent': '#665c54', '--accent-foreground': '#ebdbb2', '--destructive': '#fb4934', '--destructive-foreground': '#1d2021',
      '--border': '#383432', '--input': '#685e56', '--ring': '#8ec07c', '--pane': '#3e3a38',
    },
    light:
    {
      '--background': '#f9f1cf', '--sidebar': '#f0e5c4', '--foreground': '#282828', '--card': '#faf6d8', '--card-foreground': '#282828',
      '--popover': '#fbf3d1', '--popover-foreground': '#282828', '--primary': '#427b58', '--primary-foreground': '#ffffff',
      '--secondary': 'hsl(47, 46%, 84%)', '--secondary-foreground': '#3c3836', '--muted': 'hsl(47, 46%, 84%)', '--muted-foreground': '#665c54',
      '--accent': '#d3c4a5', '--accent-foreground': '#282828', '--destructive': '#9d0006', '--destructive-foreground': '#fbf1c7',
      '--border': '#e8dbbb', '--input': '#bdae93', '--ring': '#427b58', '--pane': '#fcf8da',
    },
  },
  solarized: {
    name: 'Solarized',
    dark:
    {
      '--background': '#163038', '--sidebar': '#132226', '--foreground': '#839496', '--card': '#143843', '--card-foreground': '#839496',
      '--popover': '#133742', '--popover-foreground': '#839496', '--primary': '#268bd2', '--primary-foreground': '#ffffff',
      '--secondary': 'hsl(195, 30%, 27%)', '--secondary-foreground': '#93a1a1', '--muted': 'hsl(195, 30%, 27%)', '--muted-foreground': '#7a9199',
      '--accent': '#5b7179', '--accent-foreground': '#f6f0dd', '--destructive': '#e53c37', '--destructive-foreground': '#fdf6e3',
      '--border': '#2e4046', '--input': '#657b83', '--ring': '#268bd2', '--pane': '#163a45',
    },
    light:
    {
      '--background': '#fdf6e3', '--sidebar': '#eee8d5', '--foreground': '#556b72', '--card': '#fffae7', '--card-foreground': '#556b72',
      '--popover': '#fff8e5', '--popover-foreground': '#556b72', '--primary': '#268bd2', '--primary-foreground': '#ffffff',
      '--secondary': 'hsl(71, 16%, 84%)', '--secondary-foreground': '#586e75', '--muted': 'hsl(71, 16%, 84%)', '--muted-foreground': '#556b72',
      '--accent': '#859698', '--accent-foreground': '#002b36', '--destructive': '#dc322f', '--destructive-foreground': '#fdf6e3',
      '--border': '#dddfdf', '--input': '#839496', '--ring': '#268bd2', '--pane': '#fffce9',
    },
  },
}

const ANSI: Record<string, Record<ThemeMode, string[]>> = {
  default: {
    dark: ['#0f111a', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#ccd0da', '#464b5d', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#ffffff'],
    light: ['#0f111a', '#e4666e', '#789940', '#b68517', '#668cdf', '#ad79cf', '#4398b8', '#8b8e98', '#464b5d', '#e4666e', '#789940', '#b68517', '#668cdf', '#ad79cf', '#4398b8', '#8d8d8d'],
  },
  claude: {
    dark: ['#1f1e1c', '#d9695f', '#8fae6b', '#d9a441', '#6f9bd1', '#b98bd0', '#5fb3b0', '#d8d2c8', '#5c564e', '#e88a80', '#a9c486', '#e8bd62', '#8fb4e0', '#cfa6e0', '#7fcfcb', '#f5f1ea'],
    light: ['#1f1e1c', '#d9695f', '#7a9856', '#b88515', '#6590c6', '#ab7dc1', '#469b99', '#938d84', '#5c564e', '#d0756b', '#7d965a', '#b18826', '#6c90ba', '#a780b7', '#4a9b97', '#928e88'],
  },
  catppuccin: {
    dark: ['#45475a', '#f38ba8', '#a6e3a1', '#f9e2af', '#89b4fa', '#f5c2e7', '#94e2d5', '#a6adc8', '#585b70', '#f37799', '#89d88b', '#ebd391', '#74a8fc', '#f2aede', '#6bd7ca', '#bac2de'],
    light: ['#5c5f77', '#d20f39', '#379821', '#c17200', '#1e66f5', '#cd5bb0', '#179299', '#818592', '#6c6f85', '#de293e', '#309923', '#bf7400', '#456eff', '#cf5aad', '#18939c', '#828591'],
  },
  dracula: {
    dark: ['#21222c', '#ff5555', '#50fa7b', '#f1fa8c', '#bd93f9', '#ff79c6', '#8be9fd', '#f8f8f2', '#6272a4', '#ff6e6e', '#69ff94', '#ffffa5', '#d6acff', '#ff92df', '#a4ffff', '#ffffff'],
    light: ['#21222c', '#fb5152', '#00a523', '#8f951e', '#a47ade', '#e15eab', '#389aad', '#8f8f89', '#6272a4', '#ef5f61', '#00a53f', '#939138', '#a67dcd', '#d269b5', '#3f9c9d', '#8d8d8d'],
  },
  github: {
    dark: ['#484f58', '#ff7b72', '#3fb950', '#d29922', '#58a6ff', '#bc8cff', '#39c5cf', '#b1bac4', '#6e7681', '#ffa198', '#56d364', '#e3b341', '#79c0ff', '#d2a8ff', '#56d4dd', '#f0f6fc'],
    light: ['#24292f', '#cf222e', '#116329', '#4d2d00', '#0969da', '#8250df', '#1b7c83', '#6e7781', '#57606a', '#a40e26', '#1a7f37', '#633c01', '#218bff', '#a475f9', '#3192aa', '#24292f'],
  },
  vscode: {
    dark: ['#000000', '#cd3131', '#0dbc79', '#e5e510', '#2472c8', '#bc3fbc', '#11a8cd', '#e5e5e5', '#666666', '#f14c4c', '#23d18b', '#f5f543', '#3b8eea', '#d670d6', '#29b8db', '#e5e5e5'],
    light: ['#000000', '#cd3131', '#00a200', '#8d9000', '#0451a5', '#bc05bc', '#0598bc', '#555555', '#666666', '#cd3131', '#00a300', '#8d9100', '#0451a5', '#bc05bc', '#0598bc', '#8b8b8b'],
  },
  'one-dark-pro': {
    dark: ['#3f4451', '#e05561', '#8cc265', '#d18f52', '#4aa5f0', '#c162de', '#42b3c2', '#d7dae0', '#4f5666', '#ff616e', '#a5e075', '#f0a45d', '#4dc4ff', '#de73ff', '#4cd1e0', '#e6e6e6'],
    light: ['#3f4451', '#e05561', '#689c3f', '#c18042', '#3794dd', '#c162de', '#219baa', '#8c8e94', '#4f5666', '#f45765', '#659c30', '#c67d34', '#0097d0', '#ca5fea', '#009cab', '#8d8d8d'],
  },
  'tokyo-night': {
    dark: ['#363b54', '#f7768e', '#73daca', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#787c99', '#363b54', '#f7768e', '#73daca', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#acb0d0'],
    light: ['#343b58', '#8c4351', '#33635c', '#8f5e15', '#2959aa', '#7b43ba', '#006c86', '#707280', '#343b58', '#8c4351', '#33635c', '#8f5e15', '#2959aa', '#7b43ba', '#006c86', '#707280'],
  },
  nord: {
    dark: ['#3b4252', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#88c0d0', '#e5e9f0', '#596377', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#8fbcbb', '#eceff4'],
    light: ['#3b4252', '#bf616a', '#7c9565', '#a7894a', '#7292b1', '#a983a2', '#5f96a5', '#8b8f95', '#596377', '#bf616a', '#7c9565', '#a7894a', '#7292b1', '#a983a2', '#699594', '#8b8e93'],
  },
  gruvbox: {
    dark: ['#282828', '#cc241d', '#98971a', '#d79921', '#458588', '#b16286', '#689d6a', '#a89984', '#928374', '#fb4934', '#b8bb26', '#fabd2f', '#83a598', '#d3869b', '#8ec07c', '#ebdbb2'],
    light: ['#8b825c', '#cc241d', '#888600', '#b37700', '#458588', '#b16286', '#5b8f5d', '#7c6f64', '#8f8071', '#9d0006', '#79740e', '#b57614', '#076678', '#8f3f71', '#427b58', '#3c3836'],
  },
  solarized: {
    dark: ['#073642', '#dc322f', '#859900', '#b58900', '#268bd2', '#d33682', '#2aa198', '#eee8d5', '#002b36', '#cb4b16', '#586e75', '#657b83', '#839496', '#6c71c4', '#93a1a1', '#fdf6e3'],
    light: ['#073642', '#dc322f', '#7b8e00', '#aa7e00', '#268bd2', '#d33682', '#13958c', '#8a8573', '#002b36', '#cb4b16', '#586e75', '#657b83', '#77888a', '#6c71c4', '#7a8787', '#8a8473'],
  },
}

const DEFAULT_ANSI_ID = 'default'

/** Shadcn-style variables → the semantic keys of the new format. */
function fromVars(v: Record<string, string>): Record<string, string> {
  return {
    canvas: v['--background'],
    sidebar: v['--sidebar'] ?? v['--background'],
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

/** True when the theme can only paint one appearance. */
export function themeIsPinned(id: string, custom: ThemeDefinition[] = []): boolean {
  const entries = findThemes(id, custom)
  if (entries.some(t => t.variants && Object.keys(t.variants).length > 0)) return false
  return entries.length === 1 && entries[0].appearance !== undefined
}

function colorsForMode(theme: ThemeDefinition, mode: ThemeMode): Record<string, string> {
  if (theme.appearance !== mode && theme.variants?.[mode]) {
    return { ...theme.colors, ...theme.variants[mode] }
  }
  return theme.colors
}

/** The entry for `id` in `mode`, else its only entry (a theme pinned to one mode), else the default. */
export function themeForMode(id: string, mode: ThemeMode, custom: ThemeDefinition[] = []): ThemeDefinition {
  const entries = findThemes(id, custom)
  const match = entries.find(t => (t.appearance ?? mode) === mode)
    ?? entries.find(t => t.variants?.[mode])
    ?? entries[0]
    ?? defaultTheme(mode)
  const appearance = match.variants?.[mode] ? mode : (match.appearance ?? mode)
  return {
    ...match,
    appearance,
    colors: colorsForMode(match, appearance),
  }
}

/**
 * The CSS custom properties a theme sets. Every key resolves, because partial
 * themes are filled from the default palette of their mode, so switching to a
 * sparse theme never leaves a variable undefined.
 */
export function resolveThemeVars(theme: ThemeDefinition): Record<string, string> {
  const source = theme.colors
  const converted = isT3Colors(source) ? convertT3Colors(source) : source
  const colors = { ...defaultTheme(theme.appearance ?? 'dark').colors, ...converted }
  const vars: Record<string, string> = {}
  for (const [key, value] of Object.entries(colors)) {
    for (const target of THEME_TOKENS[key] ?? []) vars[target] = value
  }
  // Pane and card resolve from the theme's surface unless the theme declares
  // them itself. Check the raw theme, not the merged colors, so a partial theme
  // still gets the fallback instead of the default palette's card.
  if (!('pane' in converted)) vars['--pane'] = vars['--popover']
  if (!('surfaceRaised' in converted) && 'surface' in converted) vars['--card'] = vars['--popover']
  // --secondary normally comes from `chrome`, but themes often only set
  // `secondary`; prefer that over the default palette's chrome.
  if (!('chrome' in converted) && 'secondary' in converted) vars['--secondary'] = vars['--muted']
  // Sidebar falls back to the canvas so a theme that only sets the workspace
  // still paints a matching sidebar.
  if (!('sidebar' in converted)) vars['--sidebar'] = vars['--background']
  vars['--card-foreground'] = colors.text
  vars['--popover-foreground'] = colors.text
  vars['--term-cursor-text'] = vars['--term-background']
  vars['--term-selection-foreground'] = vars['--term-foreground']
  vars['--term-scrollbar-hover'] ??= vars['--term-scrollbar']
    ; (theme.ansi ?? ANSI[DEFAULT_ANSI_ID][theme.appearance ?? 'dark']).forEach((c, i) => { vars[`--term-ansi-${i}`] = c })
  if (isT3Colors(source)) Object.assign(vars, appThemeVars(source))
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
  // Imported palettes often park `input` on top of the dialog surface.
  // Fields keep a readable theme fill, off switches use that same fill, and
  // one thumb stays readable on both the off track and primary.
  if (themeIsImported(theme)) adjustImportedControls(vars)
  return vars
}

const BUILTIN_THEME_IDS = new Set(builtinThemes.map(t => t.id))

/** Built-in palettes keep Zem's own control styling; imported files do not. */
function themeIsImported(theme: ThemeDefinition): boolean {
  return isT3Colors(theme.colors) || !BUILTIN_THEME_IDS.has(theme.id)
}

type Rgb = [number, number, number]
type Rgba = [number, number, number, number]

function cssRgba(color: string): Rgba | null {
  if (typeof document === 'undefined' || !document.body || !color) return null
  const probe = document.createElement('div')
  probe.style.color = color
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
  return a === 0 ? null : [r, g, b, a / 255]
}

function cssRgb(color: string, over?: Rgb | null): Rgb | null {
  const rgba = cssRgba(color)
  if (!rgba) return null
  const [r, g, b, a] = rgba
  if (a >= 0.999 || !over) return [r, g, b]
  return [
    Math.round(r * a + over[0] * (1 - a)),
    Math.round(g * a + over[1] * (1 - a)),
    Math.round(b * a + over[2] * (1 - a)),
  ]
}

function relLum([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrastRatio(a: Rgb, b: Rgb): number {
  const [hi, lo] = relLum(a) > relLum(b) ? [relLum(a), relLum(b)] : [relLum(b), relLum(a)]
  return (hi + 0.05) / (lo + 0.05)
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ]
}

function rgbCss([r, g, b]: Rgb): string {
  return `rgb(${r} ${g} ${b})`
}

/**
 * Keep the theme's own `input` for fields. Off switches use that same field
 * fill, so the track matches the inputs beside it.
 */
function adjustImportedControls(vars: Record<string, string>): void {
  const foreground = cssRgb(vars['--foreground'] ?? '')
  const background = cssRgb(vars['--background'] ?? '')
  const secondary = cssRgb(vars['--secondary'] ?? '')
  const pane = cssRgb(vars['--pane'] ?? '')
  if (!foreground || !background) return

  const backdrop = secondary ?? background
  const border = cssRgb(vars['--border'] ?? '', backdrop)
  const popover = cssRgb(vars['--popover'] ?? '', backdrop)
  const card = cssRgb(vars['--card'] ?? '', backdrop)
  const muted = cssRgb(vars['--muted'] ?? '', backdrop)
  const primary = cssRgb(vars['--primary'] ?? '', backdrop)
  const surfaces = [secondary, pane, background].filter((c): c is Rgb => !!c)
  const surfaceLum = surfaces.reduce((sum, c) => sum + relLum(c), 0) / surfaces.length
  const towardText = surfaceLum < 0.45 ? foreground : background
  const input = cssRgb(vars['--input'] ?? '', backdrop) ?? mixRgb(backdrop, towardText, 0.28)
  const surfaceContrast = (color: Rgb) => Math.min(...surfaces.map(s => contrastRatio(color, s)))

  // Fields stay on the theme palette. If the input surface disappears into the
  // dialog, use the nearest theme surface that still reads, never a gray wash.
  let field = input
  let fieldCss = vars['--input'] ?? rgbCss(field)
  if (surfaceContrast(field) < 1.45) {
    const palette = [border, popover, card, muted].filter((c): c is Rgb => !!c)
    const best = palette.reduce((winner, color) =>
      surfaceContrast(color) > surfaceContrast(winner) ? color : winner, field)
    if (surfaceContrast(best) > surfaceContrast(field)) {
      field = best
      fieldCss = rgbCss(field)
    }
  }
  vars['--field'] = fieldCss
  vars['--switch-track'] = fieldCss

  const thumbs = [foreground, background, cssRgb(vars['--primary-foreground'] ?? '', backdrop)].filter((c): c is Rgb => !!c)
  let thumb = foreground
  let best = -1
  for (const candidate of thumbs) {
    const score = Math.min(contrastRatio(candidate, field), primary ? contrastRatio(candidate, primary) : 99)
    if (score > best) {
      best = score
      thumb = candidate
    }
  }
  vars['--switch-thumb'] = rgbCss(thumb)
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
  root.dataset.themeId = theme.id
  if (themeIsImported(theme)) root.dataset.themeImport = 'true'
  else delete root.dataset.themeImport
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
 * Hand the next launch the colours the loading overlay should open with. The
 * overlay in `index.html` is painted before any module runs, so it cannot read
 * the theme; it reads this back instead. Keyed to the same origin, and only
 * ever read as a plain colour, so a stale or tampered entry is inert.
 */
export function rememberLoaderColors(vars: Record<string, string>): void {
  const bg = vars['--background']
  const fg = vars['--foreground']
  if (!bg || !fg) return
  try {
    localStorage.setItem('zem.loader-colors', JSON.stringify({ bg, fg }))
  } catch {
    // Storage unavailable or full: the overlay falls back to the OS preference.
  }
}

/**
 * The dialog footer is app chrome, not a theme surface: an imported theme's
 * extra CSS must not paint it. Appended after the theme's own rules in the
 * same stylesheet, so it outranks a theme `!important` of equal specificity.
 */
const FOOTER_TRANSPARENT = "[data-slot='dialog-footer']{background:transparent !important}"

const DIALOG_SLOT = ':is([data-slot="dialog-popup"],[data-slot="dialog-content"],[data-slot="command-dialog-popup"])'
const THEME_ROOT = 'html[data-theme-id]:not([data-theme-id=""])'

/** Theme CSS paints T3 footer menu labels; Zem's footer is icon buttons like the header. */
const SIDEBAR_FOOTER_ICONS = [
  `${THEME_ROOT} [data-slot="sidebar-inner"] [data-slot="sidebar-footer"]{color:inherit !important}`,
  `${THEME_ROOT} [data-slot="sidebar-inner"] [data-slot="sidebar-footer"] *{color:inherit !important}`,
  `${THEME_ROOT} [data-slot="sidebar-inner"] [data-slot="sidebar-footer"] svg{stroke:currentColor !important}`,
].join('')

/** Theme CSS forces a UI font on every node; nerd-font pane glyphs need their icon face. */
const NERD_FONT_GLYPHS = `${THEME_ROOT} [data-nerd-font]{font-family:'SymbolsNerdFontMono',monospace !important}`

/**
 * Imported themes need their own control paint. Zem's field fill is a fraction
 * of `--input`, and the switch class list always contains `bg-input/80`, so a
 * blanket input fill hides the on state and swaps the thumb with it.
 *
 * Field rules stay overridable: theme CSS comes later and can restyle inputs
 * and menus. Switch rules stay last so on/off, thumb, and primary keep working.
 */
const IMPORT_ROOT = 'html[data-theme-import]'
const IMPORT_SWITCH_ROOT = 'html[data-theme-import]:not(#zem-import-controls)'
const IMPORTED_FIELDS = [
  `${IMPORT_ROOT} :is([data-slot="input"]:not(.bg-transparent),[data-slot="textarea"]:not(.bg-transparent),textarea:not(.bg-transparent),[data-slot="number-input"],[data-slot="combobox-chips"],[data-slot="combobox-chip-input"],[data-slot="select-trigger"]:not(.bg-transparent),[data-slot="color-picker-trigger"],[data-slot="color-picker-input"],[data-slot="color-picker-format-select-trigger"],[data-slot="color-picker-eye-dropper"],[data-slot="autocomplete-input"]){background-color:var(--field);color:var(--foreground);border-style:solid;border-width:1px;border-color:var(--border)}`,
  `${IMPORT_ROOT} [data-slot="inline-slider"]{background-color:var(--field)}`,
  `${IMPORT_ROOT} [data-slot="checkbox"]:not([data-checked]){background-color:var(--field);border-color:var(--border)}`,
  `${IMPORT_ROOT} [data-slot="checkbox"][data-checked]{background-color:var(--primary);border-color:var(--primary);color:var(--switch-thumb)}`,
  `${IMPORT_ROOT} :is([data-slot="select-content"],[data-slot="dropdown-menu-content"],[data-slot="dropdown-menu-sub-content"],[data-slot="popover-content"],[data-slot="color-picker-content"],[data-slot="combobox-content"],[data-slot="context-menu-content"]){background-color:var(--popover);color:var(--popover-foreground);border-color:var(--border)}`,
].join('')
const IMPORTED_SWITCHES = [
  `${IMPORT_SWITCH_ROOT} [data-slot="switch"]{opacity:1 !important}`,
  `${IMPORT_SWITCH_ROOT} [data-slot="switch"][data-size="default"]{width:32px !important;height:18.4px !important}`,
  `${IMPORT_SWITCH_ROOT} [data-slot="switch"][data-size="sm"]{width:24px !important;height:14px !important}`,
  `${IMPORT_SWITCH_ROOT} [data-slot="switch"][data-unchecked]{background-color:var(--switch-track) !important;border-color:transparent !important}`,
  `${IMPORT_SWITCH_ROOT} [data-slot="switch"][data-checked]{background-color:var(--primary) !important;border-color:transparent !important}`,
  `${IMPORT_SWITCH_ROOT} [data-slot="switch"]::after{content:"" !important}`,
  `${IMPORT_SWITCH_ROOT} [data-slot="switch-thumb"]{display:block !important;background-color:var(--switch-thumb) !important}`,
].join('')

/** Imported muted often matches the pane, so secondary buttons and active tabs vanish. */
const CONTROL_FILLS = [
  `${THEME_ROOT} [data-pane-tile-id] [data-slot="button"].bg-muted{background-color:color-mix(in oklab, var(--muted) 84%, var(--foreground)) !important;color:var(--secondary-foreground) !important}`,
  `${THEME_ROOT} [data-pane-tile-id] [data-slot="tabs-trigger"][data-active]{background-color:var(--muted) !important;color:var(--foreground) !important}`,
].join('')

/** Variant chevrons sit on a pane row; the row carries the hover paint, not the chevron. */
const PANE_MENU_CHEVRON = '[data-pane-menu-chevron],[data-pane-menu-chevron][data-highlighted],[data-pane-menu-chevron][data-popup-open]{background:transparent !important;box-shadow:none !important}'

/** Illustrated T3 themes paint a scene on the conversation area or `body`. Zem pane tiles are opaque covers those themes never target. */
const SCENE_COVERS = [
  `html[data-theme-scene] [data-pane-tile-id] .bg-pane,html[data-theme-scene] [data-tab-item].bg-pane,html[data-theme-scene] [data-tab-item] .bg-pane{background-color:color-mix(in oklab, var(--pane) 56%, transparent) !important;-webkit-backdrop-filter:blur(18px) saturate(145%);backdrop-filter:blur(18px) saturate(145%)}`,
  `html[data-theme-scene] [data-chat-composer-form]{background:transparent !important}`,
].join('')

/** True when theme CSS paints an illustrated scene behind the workspace. */
function themeCssPaintsScene(css: string): boolean {
  return /\[data-workspace-area\s*=\s*['"]conversation['"]\]/.test(css) || /body\s*::?before/.test(css)
}

/** T3 theme CSS targets T3 slots. Point those selectors at Zem's equivalents. */
function aliasThemeCss(css: string): string {
  return css
    .replace(/\[data-slot="dialog-popup"\]/g, DIALOG_SLOT)
    .replace(/\[data-slot='dialog-popup'\]/g, DIALOG_SLOT)
    .replace(/\[data-slot="menu-trigger"\]/g, ':is([data-slot="menu-trigger"],[data-slot="dropdown-menu-trigger"],[data-slot="select-trigger"],[data-slot="color-picker-format-select-trigger"])')
    .replace(/\[data-slot='menu-trigger'\]/g, ':is([data-slot="menu-trigger"],[data-slot="dropdown-menu-trigger"],[data-slot="select-trigger"],[data-slot="color-picker-format-select-trigger"])')
    .replace(/\[data-slot="menu-popup"\]/g, ':is([data-slot="menu-popup"],[data-slot="select-content"],[data-slot="dropdown-menu-content"],[data-slot="dropdown-menu-sub-content"],[data-slot="context-menu-content"])')
    .replace(/\[data-slot='menu-popup'\]/g, ':is([data-slot="menu-popup"],[data-slot="select-content"],[data-slot="dropdown-menu-content"],[data-slot="dropdown-menu-sub-content"],[data-slot="context-menu-content"])')
    .replace(/\[data-slot="popover-popup"\]/g, ':is([data-slot="popover-popup"],[data-slot="popover-content"],[data-slot="color-picker-content"])')
    .replace(/\[data-slot='popover-popup'\]/g, ':is([data-slot="popover-popup"],[data-slot="popover-content"],[data-slot="color-picker-content"])')
    .replace(/\[data-slot="select-popup"\]/g, ':is([data-slot="select-popup"],[data-slot="select-content"])')
    .replace(/\[data-slot='select-popup'\]/g, ':is([data-slot="select-popup"],[data-slot="select-content"])')
    .replace(/\[data-slot="combobox-popup"\]/g, ':is([data-slot="combobox-popup"],[data-slot="combobox-content"])')
    .replace(/\[data-slot='combobox-popup'\]/g, ':is([data-slot="combobox-popup"],[data-slot="combobox-content"])')
    .replace(/\[data-slot="menu-item"\]/g, ':is([data-slot="menu-item"],[data-slot="dropdown-menu-item"],[data-slot="select-item"])')
    .replace(/\[data-slot='menu-item'\]/g, ':is([data-slot="menu-item"],[data-slot="dropdown-menu-item"],[data-slot="select-item"])')
    .replace(/\[data-slot="menu-sub-trigger"\]/g, ':is([data-slot="menu-sub-trigger"],[data-slot="dropdown-menu-sub-trigger"])')
    .replace(/\[data-slot='menu-sub-trigger'\]/g, ':is([data-slot="menu-sub-trigger"],[data-slot="dropdown-menu-sub-trigger"])')
    .replace(/\[data-slot="menu-checkbox-item"\]/g, ':is([data-slot="menu-checkbox-item"],[data-slot="dropdown-menu-checkbox-item"])')
    .replace(/\[data-slot='menu-checkbox-item'\]/g, ':is([data-slot="menu-checkbox-item"],[data-slot="dropdown-menu-checkbox-item"])')
    .replace(/\[data-slot="menu-radio-item"\]/g, ':is([data-slot="menu-radio-item"],[data-slot="dropdown-menu-radio-item"])')
    .replace(/\[data-slot='menu-radio-item'\]/g, ':is([data-slot="menu-radio-item"],[data-slot="dropdown-menu-radio-item"])')
    .replace(/\[data-slot\$="backdrop"\]/g, ':is([data-slot$="backdrop"],[data-slot="dialog-overlay"])')
    .replace(/\[data-slot\$='backdrop'\]/g, ':is([data-slot$="backdrop"],[data-slot="dialog-overlay"])')
    .replace(/\[class\*="bg-card\/"\]/g, '[class*="bg-card"]')
    .replace(/\[class\*='bg-card\/'\]/g, '[class*="bg-card"]')
    // T3 title-bar paint belongs on Zem's tab chips, not the bar itself.
    .replace(/\[data-chat-header\]/g, '[data-tab-item]')
    .replace(/\[data-chat-header=/g, '[data-tab-item=')
}

/** Inject the theme's extra CSS into a single style element; removed when the theme has none. */
export function applyThemeCss(css?: string): void {
  const root = document.documentElement
  if (css && themeCssPaintsScene(css)) root.dataset.themeScene = 'true'
  else delete root.dataset.themeScene
  const imported = root.dataset.themeImport === 'true'
  let el = document.getElementById('theme-css')
  if (!css && !imported) { el?.remove(); return }
  if (!el) {
    el = document.createElement('style')
    el.id = 'theme-css'
    document.head.appendChild(el)
  }
  const themeCss = css ? aliasThemeCss(css) : ''
  const extras = css
    ? `${FOOTER_TRANSPARENT}${SIDEBAR_FOOTER_ICONS}${NERD_FONT_GLYPHS}${CONTROL_FILLS}${PANE_MENU_CHEVRON}${SCENE_COVERS}`
    : ''
  el.textContent = `${imported ? IMPORTED_FIELDS : ''}\n${themeCss}\n${extras}${imported ? IMPORTED_SWITCHES : ''}`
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
/** Illustrated T3 themes embed SVG art in `css`; Out at Sea is about 97 KiB. */
export const MAX_THEME_CSS = 512 * 1024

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

function parseColorMap(input: unknown, label: string): Record<string, string> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error(`Theme needs a ${label} object.`)
  const colors: Record<string, string> = {}
  let unknown = 0
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!(key in THEME_TOKENS) && !T3_COLOR_ROLES.has(key)) { unknown++; continue }
    if (typeof value !== 'string' || !value.trim()) continue
    if (!isThemeColor(value.trim())) throw new Error(`"${key}" is not a valid CSS color: ${value}`)
    colors[key] = value.trim()
  }
  if (Object.keys(colors).length === 0 && unknown > 0) {
    throw new Error('Theme has no recognized color keys.')
  }
  return colors
}

export function normalizeTheme(input: unknown): ThemeDefinition {
  const t = input as Partial<ThemeDefinition> & { label?: string; canvas?: string; accent?: string } | null
  if (!t || typeof t !== 'object' || Array.isArray(t)) throw new Error('Expected a theme object.')
  if (t.version !== undefined && t.version !== 1) {
    throw new Error(`Unsupported theme version ${String(t.version)}. This build reads version 1.`)
  }
  const name = typeof t.name === 'string' && t.name.trim()
    ? t.name.trim()
    : typeof t.label === 'string' && t.label.trim()
      ? t.label.trim()
      : ''
  if (!name) throw new Error('Theme needs a name.')
  const id = typeof t.id === 'string' && t.id.trim()
    ? t.id.trim()
    : name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
    throw new Error('Theme needs a lowercase id like "orange-space".')
  }
  if (!t.colors || typeof t.colors !== 'object' || Array.isArray(t.colors)) throw new Error('Theme needs a colors object.')

  const colors = parseColorMap(t.colors, 'colors')
  if (typeof t.canvas === 'string' && t.canvas.trim() && !colors.canvas) colors.canvas = t.canvas.trim()
  if (typeof t.accent === 'string' && t.accent.trim() && !colors.accent) colors.accent = t.accent.trim()
  if (Object.keys(colors).length === 0) throw new Error('Theme has no colors.')

  const out: ThemeDefinition = { version: 1, id, name, colors }
  if (t.appearance === 'dark' || t.appearance === 'light') out.appearance = t.appearance

  if (t.variants !== undefined) {
    if (!t.variants || typeof t.variants !== 'object' || Array.isArray(t.variants)) {
      throw new Error('Theme "variants" must be an object.')
    }
    const variants: Partial<Record<ThemeMode, Record<string, string>>> = {}
    for (const mode of ['dark', 'light'] as const) {
      const raw = t.variants[mode]
      if (raw === undefined) continue
      variants[mode] = parseColorMap(raw, `variants.${mode}`)
    }
    if (Object.keys(variants).length) out.variants = variants
  }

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
