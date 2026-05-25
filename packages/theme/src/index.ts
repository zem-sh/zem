// Terminal builtin theme types & parsing
export type { ThemeColor, ThemeTerminalColor, GhosttyTheme } from "./ghostty";
export type { TerminalBuiltinThemeName } from "./catalog";
export {
  parseGhosttyTheme,
  parseGhosttyColor,
  parseGhosttyTerminalColor,
  colorToFloats,
  colorToRgbU32,
} from "./ghostty";
export {
  listBuiltinThemeNames,
  isBuiltinThemeName,
  getBuiltinThemeSource,
  getBuiltinTheme,
} from "./catalog";
export { BUILTIN_THEME_NAMES, BUILTIN_THEME_SOURCES } from "./builtin-themes";

// App color theme definitions
export type { ThemeDefinition } from "./app-themes";
export { themes, themeVariantToTerminalTheme, getThemeColors, applyTheme } from "./app-themes";
