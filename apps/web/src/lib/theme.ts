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
 *     background <= secondary <= popover <= card <= pane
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
      '--background': '#000000', '--foreground': '#ffffff', '--card': '#121212', '--card-foreground': '#ffffff',
      '--popover': '#0e0e0e', '--popover-foreground': '#ffffff', '--primary': '#0173e4', '--primary-foreground': '#ffffff',
      '--secondary': '#0a0a0a', '--secondary-foreground': '#fafafa', '--muted': '#242424', '--muted-foreground': '#9b9b9b',
      '--accent': '#262626', '--accent-foreground': '#9a9a9a', '--destructive': '#ff6865', '--destructive-foreground': '#fafafa',
      '--border': '#1d1d1d', '--input': 'hsl(0deg 0% 100% / 15%)', '--ring': '#737373', '--pane': '#171717',
    },
    light:
    {
      '--background': 'hsl(179, 0%, 93%)', '--foreground': '#262626', '--card': 'hsl(180, 100%, 100%)', '--card-foreground': '#262626',
      '--popover': '#ffffff', '--popover-foreground': '#262626', '--primary': '#007aff', '--primary-foreground': '#ffffff',
      '--secondary': 'hsl(240, 5%, 96%)', '--secondary-foreground': '#262626', '--muted': 'hsl(0, 0%, 95%)', '--muted-foreground': '#717171',
      '--accent': '#dcdcdc', '--accent-foreground': '#000000', '--destructive': '#ff383c', '--destructive-foreground': '#ffffff',
      '--border': 'hsl(0, 0%, 85%)', '--input': 'rgb(207, 206, 206)', '--ring': '#0067f4', '--pane': 'hsl(180, 100%, 100%)',
    },
  },
  claude: {
    name: 'Claude',
    dark:
    {
      '--background': '#171614', '--foreground': '#e3e0dd', '--card': '#272523', '--card-foreground': '#e3e0dd',
      '--popover': '#262422', '--popover-foreground': '#e3e0dd', '--primary': '#cb6f4d', '--primary-foreground': '#ffffff',
      '--secondary': '#1e1c1a', '--secondary-foreground': '#d5d1cd', '--muted': '#2d2b2a', '--muted-foreground': '#928c87',
      '--accent': '#363330', '--accent-foreground': '#cbc7c2', '--destructive': '#d74242', '--destructive-foreground': '#ffffff',
      '--border': '#2a2927', '--input': '#3a3836', '--ring': '#cb6f4d', '--pane': '#2a2725',
    },
    light:
    {
      '--background': '#ebebeb', '--foreground': '#231f1a', '--card': '#ffffff', '--card-foreground': '#231f1a',
      '--popover': '#ffffff', '--popover-foreground': '#231f1a', '--primary': '#c26847', '--primary-foreground': '#ffffff',
      '--secondary': '#f8f8f6', '--secondary-foreground': '#464039', '--muted': '#ecebe9', '--muted-foreground': '#736e68',
      '--accent': '#e5e2e0', '--accent-foreground': '#38332e', '--destructive': '#dc2828', '--destructive-foreground': '#ffffff',
      '--border': '#e7e7e7', '--input': 'hsla(38, 10.88%, 73.63%)', '--ring': '#c26847', '--pane': '#ffffff',
    },
  },
  catppuccin: {
    name: 'Catppuccin',
    dark:
    {
      '--background': '#11111b', '--foreground': '#cdd6f4', '--card': '#1f1f30', '--card-foreground': '#cdd6f4',
      '--popover': '#1e1e2e', '--popover-foreground': '#cdd6f4', '--primary': '#cba6f7', '--primary-foreground': '#11111b',
      '--secondary': '#181825', '--secondary-foreground': '#cdd6f4', '--muted': '#47495c', '--muted-foreground': '#a6adc8',
      '--accent': '#585b70', '--accent-foreground': '#cdd6f4', '--destructive': '#f38ba8', '--destructive-foreground': '#11111b',
      '--border': '#2d2e38', '--input': '#5a5d72', '--ring': '#cba6f7', '--pane': '#313244',
    },
    light:
    {
      '--background': '#e6e9ef', '--foreground': '#4c4f69', '--card': '#f3f5f9', '--card-foreground': '#4c4f69',
      '--popover': '#f1f3f7', '--popover-foreground': '#4c4f69', '--primary': '#8839ef', '--primary-foreground': '#ffffff',
      '--secondary': '#eff1f5', '--secondary-foreground': '#4c4f69', '--muted': '#ced2dc', '--muted-foreground': '#65687e',
      '--accent': '#ccd0da', '--accent-foreground': '#4c4f69', '--destructive': '#d20f39', '--destructive-foreground': '#eff1f5',
      '--border': '#dce0e8', '--input': '#bcc0cc', '--ring': '#8839ef', '--pane': '#f5f7fb',
    },
  },
  dracula: {
    name: 'Dracula',
    dark:
    {
      '--background': '#191a21', '--foreground': '#f8f8f2', '--card': '#292b38', '--card-foreground': '#f8f8f2',
      '--popover': '#282a36', '--popover-foreground': '#f8f8f2', '--primary': '#bd93f9', '--primary-foreground': '#191a21',
      '--secondary': '#21222c', '--secondary-foreground': '#f8f8f2', '--muted': '#444652', '--muted-foreground': '#7081b4',
      '--accent': '#44475a', '--accent-foreground': '#f8f8f2', '--destructive': '#ff5555', '--destructive-foreground': '#191a21',
      '--border': '#424450', '--input': '#46495c', '--ring': '#815cd6', '--pane': '#343746',
    },
    light:
    {
      '--background': '#f5f6fb', '--foreground': '#191a21', '--card': '#ffffff', '--card-foreground': '#191a21',
      '--popover': '#fdffff', '--popover-foreground': '#191a21', '--primary': '#9268ca', '--primary-foreground': '#ffffff',
      '--secondary': '#f7f8ff', '--secondary-foreground': '#191a21', '--muted': 'hsl(240, 25%, 97%)', '--muted-foreground': '#5c6375',
      '--accent': '#dbdde9', '--accent-foreground': '#191a21', '--destructive': '#da2e36', '--destructive-foreground': '#ffffff',
      '--border': '#e6e8ef', '--input': '#d9dbe7', '--ring': '#9268ca', '--pane': '#ffffff',
    },
  },
  github: {
    name: 'GitHub',
    dark:
    {
      '--background': '#010409', '--foreground': '#f0f6fc', '--card': '#161c24', '--card-foreground': '#f0f6fc',
      '--popover': '#151b23', '--popover-foreground': '#f0f6fc', '--primary': '#4493f8', '--primary-foreground': '#ffffff',
      '--secondary': '#0d1117', '--secondary-foreground': '#f0f6fc', '--muted': 'hsl(212, 16%, 17%)', '--muted-foreground': '#9198a1',
      '--accent': '#404750', '--accent-foreground': '#f0f6fc', '--destructive': '#f85149', '--destructive-foreground': '#010409',
      '--border': '#26292d', '--input': '#424952', '--ring': '#4493f8', '--pane': '#181e26',
    },
    light:
    {
      '--background': '#e1e7ec', '--foreground': '#1f2328', '--card': '#ffffff', '--card-foreground': '#1f2328',
      '--popover': '#ffffff', '--popover-foreground': '#1f2328', '--primary': '#0969da', '--primary-foreground': '#ffffff',
      '--secondary': '#f1f2f2', '--secondary-foreground': '#1f2328', '--muted': 'hsl(212, 38%, 96%)', '--muted-foreground': '#59636e',
      '--accent': '#d1d9e0', '--accent-foreground': '#1f2328', '--destructive': '#d1242f', '--destructive-foreground': '#ffffff',
      '--border': '#d5dde4', '--input': 'hsl(208, 40.22%, 85.78%)', '--ring': '#0969da', '--pane': '#ffffff',
    },
  },
  vscode: {
    name: 'VS Code',
    dark:
    {
      '--background': '#181818', '--foreground': '#cccccc', '--card': '#202020', '--card-foreground': '#cccccc',
      '--popover': '#1f1f1f', '--popover-foreground': '#cccccc', '--primary': '#0078d4', '--primary-foreground': '#ffffff',
      '--secondary': '#191919', '--secondary-foreground': '#cccccc', '--muted': '#313131', '--muted-foreground': '#9d9d9d',
      '--accent': '#333333', '--accent-foreground': '#cccccc', '--destructive': '#f85149', '--destructive-foreground': '#ffffff',
      '--border': '#2b2b2b', '--input': '#3c3c3c', '--ring': '#0078d4', '--pane': '#222222',
    },
    light:
    {
      '--background': '#f2f2f2', '--foreground': '#3b3b3b', '--card': '#ffffff', '--card-foreground': '#3b3b3b',
      '--popover': '#fafafa', '--popover-foreground': '#3b3b3b', '--primary': '#005fb8', '--primary-foreground': '#ffffff',
      '--secondary': '#f1f4f9', '--secondary-foreground': '#3b3b3b', '--muted': 'hsl(0, 0%, 94%)', '--muted-foreground': '#616161',
      '--accent': '#d3d3d3', '--accent-foreground': '#000000', '--destructive': '#f75048', '--destructive-foreground': '#ffffff',
      '--border': '#e7e7e7', '--input': '#cecece', '--ring': '#005fb8', '--pane': '#ffffff',
    },
  },
  'one-dark-pro': {
    name: 'One Dark Pro',
    dark:
    {
      '--background': '#181a1f', '--foreground': '#abb2bf', '--card': '#22262c', '--card-foreground': '#abb2bf',
      '--popover': '#21252b', '--popover-foreground': '#abb2bf', '--primary': '#61afef', '--primary-foreground': '#181a1f',
      '--secondary': '#1d1f23', '--secondary-foreground': '#abb2bf', '--muted': '#2d323d', '--muted-foreground': '#7f848e',
      '--accent': '#3b4048', '--accent-foreground': '#abb2bf', '--destructive': '#e06c75', '--destructive-foreground': '#181a1f',
      '--border': '#2c313a', '--input': '#3e4452', '--ring': '#61afef', '--pane': '#282c34',
    },
    light:
    {
      '--background': '#f5f6fa', '--foreground': '#181a1f', '--card': '#ffffff', '--card-foreground': '#181a1f',
      '--popover': '#fdffff', '--popover-foreground': '#181a1f', '--primary': '#3887c4', '--primary-foreground': '#ffffff',
      '--secondary': '#f7f8fb', '--secondary-foreground': '#181a1f', '--muted': '#e3e6ed', '--muted-foreground': '#616368',
      '--accent': '#dbdee3', '--accent-foreground': '#181a1f', '--destructive': '#c1505b', '--destructive-foreground': '#ffffff',
      '--border': '#e5e8ee', '--input': '#d8dce5', '--ring': '#3887c4', '--pane': '#ffffff',
    },
  },
  'tokyo-night': {
    name: 'Tokyo Night',
    dark:
    {
      '--background': '#101014', '--foreground': '#a9b1d6', '--card': '#17171f', '--card-foreground': '#a9b1d6',
      '--popover': '#16161e', '--popover-foreground': '#a9b1d6', '--primary': '#7aa2f7', '--primary-foreground': '#101014',
      '--secondary': '#13131a', '--secondary-foreground': '#a9b1d6', '--muted': '#202330', '--muted-foreground': '#787c99',
      '--accent': '#232433', '--accent-foreground': '#a9b1d6', '--destructive': '#f7768e', '--destructive-foreground': '#101014',
      '--border': '#1e202e', '--input': '#363b54', '--ring': '#7aa2f7', '--pane': '#1a1b26',
    },
    light:
    {
      '--background': '#d6d8df', '--foreground': '#343b59', '--card': '#e1e2e8', '--card-foreground': '#343b59',
      '--popover': '#dcdee3', '--popover-foreground': '#343b59', '--primary': '#2959aa', '--primary-foreground': '#ffffff',
      '--secondary': '#dadce3', '--secondary-foreground': '#363c4d', '--muted': 'hsl(225, 16%, 87%)', '--muted-foreground': '#5c5e6c',
      '--accent': '#c2c3c8', '--accent-foreground': '#343b59', '--destructive': '#bd4040', '--destructive-foreground': '#ffffff',
      '--border': '#d0d4e3', '--input': '#bdc1cf', '--ring': '#2959aa', '--pane': '#e6e7ed',
    },
  },
  nord: {
    name: 'Nord',
    dark:
    {
      '--background': '#2e3440', '--foreground': '#d8dee9', '--card': '#434c5e', '--card-foreground': '#d8dee9',
      '--popover': '#3d4454', '--popover-foreground': '#d8dee9', '--primary': '#88c0d0', '--primary-foreground': '#2e3440',
      '--secondary': '#3b4252', '--secondary-foreground': '#e5e9f0', '--muted': '#4e586c', '--muted-foreground': '#959ca8',
      '--accent': '#4f596d', '--accent-foreground': '#eceff4', '--destructive': '#de7c84', '--destructive-foreground': '#2e3440',
      '--border': '#4c566a', '--input': '#515b6f', '--ring': '#88c0d0', '--pane': '#454e60',
    },
    light:
    {
      '--background': 'hsl(240, 32.77%, 96.28%)', '--foreground': '#2e3440', '--card': '#fcffff', '--card-foreground': '#2e3440',
      '--popover': '#fbffff', '--popover-foreground': '#2e3440', '--primary': '#548a9a', '--primary-foreground': '#ffffff',
      '--secondary': 'hsl(240, 16%, 99%)', '--secondary-foreground': '#2e3440', '--muted': '#e0e6f2', '--muted-foreground': '#606369',
      '--accent': '#d8deea', '--accent-foreground': '#2e3440', '--destructive': '#b65963', '--destructive-foreground': '#ffffff',
      '--border': '#c2c7db', '--input': '#d6dce8', '--ring': '#548a9a', '--pane': '#feffff',
    },
  },
  gruvbox: {
    name: 'Gruvbox',
    dark:
    {
      '--background': '#1d2021', '--foreground': '#ebdbb2', '--card': '#3c3836', '--card-foreground': '#ebdbb2',
      '--popover': '#32302f', '--popover-foreground': '#ebdbb2', '--primary': '#8ec07c', '--primary-foreground': '#1d2021',
      '--secondary': '#282828', '--secondary-foreground': '#ebdbb2', '--muted': '#524b47', '--muted-foreground': '#a89984',
      '--accent': '#665c54', '--accent-foreground': '#ebdbb2', '--destructive': '#fb4934', '--destructive-foreground': '#1d2021',
      '--border': '#383432', '--input': '#685e56', '--ring': '#8ec07c', '--pane': '#3e3a38',
    },
    light:
    {
      '--background': '#f0e5c4', '--foreground': '#282828', '--card': '#faf6d8', '--card-foreground': '#282828',
      '--popover': '#fbf3d1', '--popover-foreground': '#282828', '--primary': '#427b58', '--primary-foreground': '#ffffff',
      '--secondary': '#f9f1cf', '--secondary-foreground': '#3c3836', '--muted': 'hsl(47, 46%, 84%)', '--muted-foreground': '#665c54',
      '--accent': '#d3c4a5', '--accent-foreground': '#282828', '--destructive': '#9d0006', '--destructive-foreground': '#fbf1c7',
      '--border': '#e8dbbb', '--input': '#bdae93', '--ring': '#427b58', '--pane': '#fcf8da',
    },
  },
  solarized: {
    name: 'Solarized',
    dark:
    {
      '--background': '#132226', '--foreground': '#839496', '--card': '#143843', '--card-foreground': '#839496',
      '--popover': '#133742', '--popover-foreground': '#839496', '--primary': '#268bd2', '--primary-foreground': '#ffffff',
      '--secondary': '#163038', '--secondary-foreground': '#93a1a1', '--muted': 'hsl(195, 30%, 27%)', '--muted-foreground': '#7a9199',
      '--accent': '#5b7179', '--accent-foreground': '#f6f0dd', '--destructive': '#e53c37', '--destructive-foreground': '#fdf6e3',
      '--border': '#2e4046', '--input': '#657b83', '--ring': '#268bd2', '--pane': '#163a45',
    },
    light:
    {
      '--background': '#eee8d5', '--foreground': '#556b72', '--card': '#fffae7', '--card-foreground': '#556b72',
      '--popover': '#fff8e5', '--popover-foreground': '#556b72', '--primary': '#268bd2', '--primary-foreground': '#ffffff',
      '--secondary': '#fdf6e3', '--secondary-foreground': '#586e75', '--muted': 'hsl(71, 16%, 84%)', '--muted-foreground': '#556b72',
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
