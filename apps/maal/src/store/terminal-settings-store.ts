import { create } from 'zustand'
import { listBuiltinThemeNames } from '@maal/theme'
import type { ShaderPreset } from '@/components/pane-views/terminal-shaders'
import type { DemoKind } from '@/components/pane-views/terminal-demos'

export type RendererChoice = 'auto' | 'webgpu' | 'webgl2'
export type FontPresetKey = 'fira-code' | 'jetbrains'
export type FontHintTarget = 'auto' | 'light' | 'normal'

interface TerminalSettingsState {
  renderer: RendererChoice
  fontSize: number
  ptyUrl: string
  fontFamily: FontPresetKey
  ligatures: boolean
  fontHinting: boolean
  fontHintTarget: FontHintTarget
  selectedLocalFont: string
  localFontOptions: string[]
  activeTheme: string
  themeNames: string[]
  mouseMode: 'auto' | 'on' | 'off'
  activeShaders: ShaderPreset[]
  demoKind: DemoKind
  fontHint: string

  setRenderer: (v: RendererChoice) => void
  setFontSize: (v: number) => void
  setPtyUrl: (v: string) => void
  setFontFamily: (v: FontPresetKey) => void
  setLigatures: (v: boolean) => void
  setFontHinting: (v: boolean) => void
  setFontHintTarget: (v: FontHintTarget) => void
  setSelectedLocalFont: (v: string) => void
  setLocalFontOptions: (v: string[]) => void
  setActiveTheme: (v: string) => void
  setThemeNames: (v: string[]) => void
  setMouseMode: (v: 'auto' | 'on' | 'off') => void
  toggleShader: (v: ShaderPreset) => void
  setDemoKind: (v: DemoKind) => void
  setFontHint: (v: string) => void
}

const DEFAULT_THEME_NAME = 'Aizen Dark'
const defaultThemeNames = listBuiltinThemeNames()
const initialTheme = defaultThemeNames.includes(DEFAULT_THEME_NAME) ? DEFAULT_THEME_NAME : ''

export const useTerminalSettings = create<TerminalSettingsState>((set) => ({
  renderer: 'auto',
  fontSize: 18,
  ptyUrl: 'ws://localhost:8787/pty',
  fontFamily: 'fira-code',
  ligatures: true,
  fontHinting: false,
  fontHintTarget: 'auto',
  selectedLocalFont: '',
  localFontOptions: [],
  activeTheme: initialTheme,
  themeNames: defaultThemeNames,
  mouseMode: 'auto',
  activeShaders: [],
  demoKind: 'basic',
  fontHint: '',

  setRenderer: (v) => set({ renderer: v }),
  setFontSize: (v) => set({ fontSize: v }),
  setPtyUrl: (v) => set({ ptyUrl: v }),
  setFontFamily: (v) => set({ fontFamily: v }),
  setLigatures: (v) => set({ ligatures: v }),
  setFontHinting: (v) => set({ fontHinting: v }),
  setFontHintTarget: (v) => set({ fontHintTarget: v }),
  setSelectedLocalFont: (v) => set({ selectedLocalFont: v }),
  setLocalFontOptions: (v) => set({ localFontOptions: v }),
  setActiveTheme: (v) => set({ activeTheme: v }),
  setThemeNames: (v) => set({ themeNames: v }),
  setMouseMode: (v) => set({ mouseMode: v }),
  toggleShader: (v) => set(s => ({
    activeShaders: s.activeShaders.includes(v)
      ? s.activeShaders.filter(p => p !== v)
      : [...s.activeShaders, v],
  })),
  setDemoKind: (v) => set({ demoKind: v }),
  setFontHint: (v) => set({ fontHint: v }),
}))
