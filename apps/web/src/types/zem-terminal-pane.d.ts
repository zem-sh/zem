declare module '@zem/terminal-pane' {
  export function registerTerminalPane(): void
  export function setAddonApi(api: { runPaneQuery: (paneKind: string, query: string, params?: string) => Promise<unknown>; runPaneMutation: (paneKind: string, mutation: string, params?: string) => Promise<unknown> }): void
  export function setConfigHelpers(updateFn: (section: string, key: string, value: unknown) => void, getFn: () => { terminal: Record<string, unknown> }): void
  export const useTerminalSettings: {
    (selector: (state: TerminalSettingsState) => TerminalSettingsState[keyof TerminalSettingsState]): TerminalSettingsState[keyof TerminalSettingsState]
    (): TerminalSettingsState
    getState(): TerminalSettingsState
    setState(partial: Partial<TerminalSettingsState> | ((state: TerminalSettingsState) => Partial<TerminalSettingsState>)): void
  }
  export type RendererChoice = 'auto' | 'webgpu' | 'webgl2'
  export type FontPresetKey = 'fira-code' | 'jetbrains'
  export type FontHintTarget = 'auto' | 'light' | 'normal'
  export const GHOSTTY_VERSION: string

  interface TerminalSettingsState {
    renderer: RendererChoice
    fontSize: number
    fontFamily: FontPresetKey
    ligatures: boolean
    fontHinting: boolean
    fontHintTarget: FontHintTarget
    selectedLocalFont: string
    localFontOptions: string[]
    activeTheme: string
    themeNames: string[]
    mouseMode: 'auto' | 'on' | 'off'
    activeShaders: readonly string[]
    demoKind: string
    fontHint: string
    setRenderer: (v: RendererChoice) => void
    setFontSize: (v: number) => void
    setFontFamily: (v: FontPresetKey) => void
    setLigatures: (v: boolean) => void
    setFontHinting: (v: boolean) => void
    setFontHintTarget: (v: FontHintTarget) => void
    setSelectedLocalFont: (v: string) => void
    setLocalFontOptions: (v: string[]) => void
    setActiveTheme: (v: string) => void
    setThemeNames: (v: string[]) => void
    setMouseMode: (v: 'auto' | 'on' | 'off') => void
    toggleShader: (v: string) => void
    setDemoKind: (v: string) => void
    setFontHint: (v: string) => void
  }
}
