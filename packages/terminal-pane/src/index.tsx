import {
  Terminal,
  createWebSocketPtyTransport,
  type PtyTransport,
  type TerminalFontSource,
} from './terminal/internal'

import { getBuiltinTheme, type GhosttyTheme } from '@maal/theme'

import { useEffect, useRef, useCallback, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Terminal as TerminalIcon } from 'lucide-react'
import { createDemoController } from './demos'
import { shaderStagesForPresets } from './shaders'
import { useTerminalSettings } from './settings-store'
import { TerminalSearchBar, type TerminalSearchState } from './search-ui'
import { usePane, paneRegistry, type PaneComponentProps } from '@maal/pane'
import { paneMeta } from './session-meta'

// OSC 7 PWD regex: ESC ] 7 ; file://hostname/path ST
// where ST can be ESC \ (string terminator) or BEL (\x07)
const OSC7_RE = /\x1b\]7;file:\/\/[^/]+([^\x1b\x07]+)(?:\x1b\\|\x07)/g

function resolveCssColorToRgb(raw: string): { r: number; g: number; b: number } | null {
  const el = document.createElement('div')
  el.style.color = raw
  document.body.appendChild(el)
  const rgb = getComputedStyle(el).color
  el.remove()
  const m = rgb.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  if (!m) return null
  return { r: parseInt(m[1]), g: parseInt(m[2]), b: parseInt(m[3]) }
}

function patchCardBg(theme: GhosttyTheme, name: string) {
  if (name !== 'Default Style Dark' && name !== 'Default Style Light') return
  const cardVal = getComputedStyle(document.documentElement).getPropertyValue('--card').trim()
  if (!cardVal) return
  const rgb = resolveCssColorToRgb(cardVal)
  if (rgb) theme.colors.background = rgb
}

type FontPresetKey = 'fira-code' | 'jetbrains'

const FONT_URL_FIRA_CODE = 'https://cdn.jsdelivr.net/gh/tonsky/FiraCode@6.2/distr/ttf/FiraCode-Regular.ttf'
const FONT_URL_JETBRAINS_MONO = 'https://cdn.jsdelivr.net/gh/ryanoasis/nerd-fonts@v3.4.0/patched-fonts/JetBrainsMono/NoLigatures/Regular/JetBrainsMonoNLNerdFontMono-Regular.ttf'
const FONT_URL_JETBRAINS_MONO_BOLD = 'https://cdn.jsdelivr.net/gh/ryanoasis/nerd-fonts@v3.4.0/patched-fonts/JetBrainsMono/NoLigatures/Bold/JetBrainsMonoNLNerdFontMono-Bold.ttf'
const FONT_URL_JETBRAINS_MONO_ITALIC = 'https://cdn.jsdelivr.net/gh/ryanoasis/nerd-fonts@v3.4.0/patched-fonts/JetBrainsMono/NoLigatures/Italic/JetBrainsMonoNLNerdFontMono-Italic.ttf'
const FONT_URL_JETBRAINS_MONO_BOLD_ITALIC = 'https://cdn.jsdelivr.net/gh/ryanoasis/nerd-fonts@v3.4.0/patched-fonts/JetBrainsMono/NoLigatures/BoldItalic/JetBrainsMonoNLNerdFontMono-BoldItalic.ttf'
const FONT_URL_NERD_SYMBOLS = 'https://cdn.jsdelivr.net/gh/ryanoasis/nerd-fonts@v3.4.0/patched-fonts/NerdFontsSymbolsOnly/SymbolsNerdFontMono-Regular.ttf'
const FONT_URL_NOTO_SYMBOLS = 'https://cdn.jsdelivr.net/gh/notofonts/noto-fonts@main/unhinted/ttf/NotoSansSymbols2/NotoSansSymbols2-Regular.ttf'
const FONT_URL_SYMBOLA = 'https://cdn.jsdelivr.net/gh/ChiefMikeK/ttf-symbola@master/Symbola.ttf'
const FONT_URL_NOTO_CANADIAN_ABORIGINAL = 'https://cdn.jsdelivr.net/gh/notofonts/noto-fonts@main/unhinted/ttf/NotoSansCanadianAboriginal/NotoSansCanadianAboriginal-Regular.ttf'
const FONT_URL_NOTO_COLOR_EMOJI = 'https://cdn.jsdelivr.net/gh/googlefonts/noto-emoji@main/fonts/NotoColorEmoji.ttf'
const FONT_URL_OPENMOJI = 'https://cdn.jsdelivr.net/gh/hfg-gmuend/openmoji@master/font/OpenMoji-black-glyf/OpenMoji-black-glyf.ttf'
const FONT_URL_NOTO_CJK_SC = 'https://cdn.jsdelivr.net/gh/notofonts/noto-cjk@main/Sans/OTF/SimplifiedChinese/NotoSansCJKsc-Regular.otf'

const FONT_PRESETS: Record<FontPresetKey, { localVariants: Array<{ suffix: string; matchers: string[] }>; bundledFaces?: Array<{ label: string; url: string }> }> = {
  'fira-code': {
    localVariants: [
      { suffix: '', matchers: ['fira code', 'firacode', 'fira code regular'] },
      { suffix: 'bold', matchers: ['fira code bold', 'firacode bold'] },
      { suffix: 'italic', matchers: ['fira code italic', 'firacode italic'] },
      { suffix: 'bold italic', matchers: ['fira code bold italic', 'firacode bold italic', 'fira code retina'] },
    ],
    bundledFaces: [{ label: 'Fira Code Regular', url: FONT_URL_FIRA_CODE }],
  },
  jetbrains: {
    localVariants: [
      { suffix: '', matchers: ['jetbrains mono nl nerd font mono regular', 'jetbrains mono nl nerd font mono', 'jetbrains mono nl', 'jetbrains mono'] },
      { suffix: 'bold', matchers: ['jetbrains mono nl nerd font mono bold', 'jetbrains mono nl bold', 'jetbrains mono bold', 'jetbrainsmono nerd font mono bold'] },
      { suffix: 'italic', matchers: ['jetbrains mono nl nerd font mono italic', 'jetbrains mono nl italic', 'jetbrains mono italic', 'jetbrainsmono nerd font mono italic'] },
      { suffix: 'bold italic', matchers: ['jetbrains mono nl nerd font mono bold italic', 'jetbrains mono nl bold italic', 'jetbrains mono bold italic', 'jetbrains mono nl italic bold', 'jetbrains mono italic bold', 'jetbrainsmono nerd font mono bold italic'] },
    ],
  },
}

function buildFontSourcesForSelection(value: string, localMatcher: string): TerminalFontSource[] {
  const sources: TerminalFontSource[] = []
  if (localMatcher) {
    sources.push({ type: 'local', label: `local:${localMatcher}`, matchers: [localMatcher], required: true })
  }
  const preset = FONT_PRESETS[value as FontPresetKey]
  if (preset) {
    const baseLabel = value.replace('-', ' ')
    for (const variant of preset.localVariants) {
      sources.push({ type: 'local', label: variant.suffix ? `local:${baseLabel} ${variant.suffix}` : `local:${baseLabel}`, matchers: variant.matchers })
    }
    for (const face of preset.bundledFaces ?? []) {
      sources.push({ type: 'url', label: face.label, url: face.url })
    }
  }
  sources.push({ type: 'url', label: 'JetBrains Mono Regular', url: FONT_URL_JETBRAINS_MONO })
  sources.push({ type: 'url', label: 'JetBrains Mono Bold', url: FONT_URL_JETBRAINS_MONO_BOLD })
  sources.push({ type: 'url', label: 'JetBrains Mono Italic', url: FONT_URL_JETBRAINS_MONO_ITALIC })
  sources.push({ type: 'url', label: 'JetBrains Mono Bold Italic', url: FONT_URL_JETBRAINS_MONO_BOLD_ITALIC })
  sources.push({ type: 'url', label: 'Symbols Nerd Font Mono', url: FONT_URL_NERD_SYMBOLS })
  sources.push({ type: 'local', label: 'Apple Symbols', matchers: ['apple symbols', 'applesymbols', 'apple symbols regular'], required: true })
  sources.push({ type: 'url', label: 'Noto Sans Symbols 2', url: FONT_URL_NOTO_SYMBOLS })
  sources.push({ type: 'url', label: 'Symbola', url: FONT_URL_SYMBOLA })
  sources.push({ type: 'local', label: 'Noto Sans Canadian Aboriginal / Euphemia UCAS', matchers: ['noto sans canadian aboriginal', 'notosanscanadianaboriginal', 'euphemia ucas', 'euphemiaucas'] })
  sources.push({ type: 'url', label: 'Noto Sans Canadian Aboriginal', url: FONT_URL_NOTO_CANADIAN_ABORIGINAL })
  sources.push({ type: 'local', label: 'Apple Color Emoji', matchers: ['apple color emoji', 'applecoloremoji'], required: true })
  sources.push({ type: 'url', label: 'Noto Color Emoji', url: FONT_URL_NOTO_COLOR_EMOJI })
  sources.push({ type: 'url', label: 'OpenMoji', url: FONT_URL_OPENMOJI })
  sources.push({ type: 'url', label: 'Noto Sans CJK SC', url: FONT_URL_NOTO_CJK_SC })
  return sources
}

function TerminalPaneInner({ id, isFocused }: PaneComponentProps) {
  const terminalRef = useRef<Terminal | null>(null)

  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchState, setSearchState] = useState<TerminalSearchState>({
    query: '',
    active: false,
    pending: false,
    complete: false,
    total: 0,
    selectedIndex: null,
  })
  const onSearchStateRef = useRef(setSearchState)
  onSearchStateRef.current = setSearchState
  const demoRef = useRef<ReturnType<typeof createDemoController> | null>(null)
  const resizeRafRef = useRef(0)
  const ptyTransportRef = useRef<PtyTransport | null>(null)

  const renderer = useTerminalSettings(s => s.renderer)
  const fontSize = useTerminalSettings(s => s.fontSize)
  const fontFamily = useTerminalSettings(s => s.fontFamily)
  const ligatures = useTerminalSettings(s => s.ligatures)
  const fontHinting = useTerminalSettings(s => s.fontHinting)
  const fontHintTarget = useTerminalSettings(s => s.fontHintTarget)
  const selectedLocalFont = useTerminalSettings(s => s.selectedLocalFont)
  const activeTheme = useTerminalSettings(s => s.activeTheme)
  const mouseMode = useTerminalSettings(s => s.mouseMode)
  const activeShaders = useTerminalSettings(s => s.activeShaders)

  const { rootRef } = usePane(
    id,
    isFocused,
    () => terminalRef.current?.focus(),
    (action) => {
      const app = terminalRef.current
      if (!app) return
      if (action === 'clear') app.clearScreen()
      else if (action === 'copy') app.copySelectionToClipboard()
      else if (action === 'paste') app.pasteFromClipboard()
    },
  )

  const queueResize = useCallback(() => {
    if (resizeRafRef.current) return
    resizeRafRef.current = requestAnimationFrame(() => {
      resizeRafRef.current = 0
      terminalRef.current?.updateSize(true)
    })
  }, [])

  const getAdaptivePtyTransport = useCallback((): PtyTransport => {
    if (!ptyTransportRef.current) {
      ptyTransportRef.current = createWebSocketPtyTransport()
    }
    return ptyTransportRef.current
  }, [])

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    let disposed = false

    const meta = paneMeta.get(id)

    // Hook into PTY output to detect OSC 7 PWD changes
    const beforeRenderOutput = (payload: { text: string; source: string }): string | null | void => {
      const text = payload.text
      if (text.includes('\x1b]7;')) {
        OSC7_RE.lastIndex = 0
        const match = OSC7_RE.exec(text)
        if (match?.[1]) {
          const cwd = decodeURIComponent(match[1])
          paneMeta.set(id, { cwd })
          window.dispatchEvent(new CustomEvent('pane-cwd', { detail: { paneId: id, cwd } }))
        }
      }
      return undefined // don't modify the output
    }

    const r = new Terminal({
      root: el,
      autoInit: false,
      appOptions: {
        renderer,
        fontSize,
        ligatures,
        fontHinting,
        fontHintTarget,
        fontSizeMode: 'em' as const,
        alphaBlending: 'native' as const,
        fontSources: buildFontSourcesForSelection(fontFamily, selectedLocalFont),
        ptyTransport: getAdaptivePtyTransport(),
        beforeRenderOutput,
        callbacks: {
          onSearchState: (state: TerminalSearchState) => {
            onSearchStateRef.current(state)
          },
        },
      },
    })
    terminalRef.current = r
    paneMeta.set(id, { terminal: r })
    demoRef.current = createDemoController(r)
    r.setMouseMode(mouseMode)
    r.setShaderStages(shaderStagesForPresets(activeShaders))
    void (async () => {
      await r.init()
      if (disposed) return
      if (activeTheme) {
        const theme = getBuiltinTheme(activeTheme)
        if (theme) {
          patchCardBg(theme, activeTheme)
          r.applyTheme(theme, activeTheme)
        }
      }
      await new Promise(resolve => requestAnimationFrame(() => resolve(undefined)))
      r.updateSize(true)

      // Feed saved scrollback if available
      const savedScrollback = meta?.scrollback
      if (savedScrollback) {
        r.sendInput(savedScrollback)
      }

      // Connect PTY with cwd
      const cwd = meta?.cwd
      invoke<number>('plugin:terminal-pane|get_pty_port').then(port => {
        if (disposed) return
        if (port > 0) {
          r.connectPty(`ws://127.0.0.1:${port}/pty`, cwd)
        }
      }).catch(() => { /* PTY server not available */ })

      r.focus()
    })()

    return () => {
      disposed = true
      // Save scrollback before destroying
      try {
        const scrollback = r.getScrollbackText()
        if (scrollback) {
          paneMeta.set(id, { scrollback })
        }
      } catch {
        // ignore scrollback extraction errors
      }
      paneMeta.delete(id)
      demoRef.current?.stop()
      r.destroy()
      ptyTransportRef.current?.destroy?.()
      ptyTransportRef.current = null
      terminalRef.current = null
    }
  }, [id])

  useEffect(() => {
    terminalRef.current?.setRenderer(renderer)
  }, [renderer])

  useEffect(() => {
    terminalRef.current?.setFontSize(fontSize)
  }, [fontSize])

  useEffect(() => {
    const r = terminalRef.current
    if (!r) return
    void (async () => {
      try {
        await r.setFontSources(buildFontSourcesForSelection(fontFamily, selectedLocalFont))
      } catch { /* ignore */ }
    })()
  }, [fontFamily, selectedLocalFont])

  useEffect(() => {
    const r = terminalRef.current
    if (!r) return
    r.setLigatures(ligatures)
    r.setFontHintTarget(fontHintTarget)
    r.setFontHinting(fontHinting)
  }, [ligatures, fontHintTarget, fontHinting])

  useEffect(() => {
    const r = terminalRef.current
    if (!r) return
    if (!activeTheme) { r.resetTheme(); return }
    const theme = getBuiltinTheme(activeTheme)
    if (!theme) return
    try {
      patchCardBg(theme, activeTheme)
      r.applyTheme(theme, activeTheme)
    } catch { /* ignore */ }
  }, [activeTheme])

  useEffect(() => {
    terminalRef.current?.setMouseMode(mouseMode)
  }, [mouseMode])

  useEffect(() => {
    const r = terminalRef.current
    if (!r) return
    r.setShaderStages(shaderStagesForPresets(activeShaders))
  }, [activeShaders])

  useEffect(() => {
    window.addEventListener('resize', queueResize)
    return () => window.removeEventListener('resize', queueResize)
  }, [queueResize])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.repeat) return
      if (!isFocused) return
      const isMac = navigator.platform.toLowerCase().includes('mac')
      const mod = isMac ? e.metaKey : e.ctrlKey
      if (mod && !e.altKey && e.key === '/') {
        e.preventDefault()
        e.stopPropagation()
        setSearchOpen(prev => !prev)
      }
    }
    window.addEventListener('keydown', handler, { capture: true })
    return () => window.removeEventListener('keydown', handler, { capture: true })
  }, [isFocused])

  const handleSearchQueryChange = useCallback((query: string) => {
    setSearchQuery(query)
    terminalRef.current?.setSearchQuery(query)
  }, [])

  const handleSearchNext = useCallback(() => {
    terminalRef.current?.searchNext()
  }, [])

  const handleSearchPrevious = useCallback(() => {
    terminalRef.current?.searchPrevious()
  }, [])

  const handleSearchClear = useCallback(() => {
    terminalRef.current?.clearSearch()
    setSearchQuery('')
    setSearchState({
      query: '',
      active: false,
      pending: false,
      complete: false,
      total: 0,
      selectedIndex: null,
    })
  }, [])

  const handleSearchClose = useCallback(() => {
    setSearchOpen(false)
    terminalRef.current?.focus()
  }, [])

  return (
    <div className="relative w-full h-full">
      <div ref={rootRef} className="w-full h-full" />
      <TerminalSearchBar
        open={searchOpen}
        query={searchQuery}
        onQueryChange={handleSearchQueryChange}
        searchState={searchState}
        onNext={handleSearchNext}
        onPrevious={handleSearchPrevious}
        onClear={handleSearchClear}
        onClose={handleSearchClose}
      />
    </div>
  )
}

export function TerminalPane(props: PaneComponentProps) {
  return <TerminalPaneInner {...props} />
}

export function registerTerminalPane(): void {
  paneRegistry.register({
    kind: 'terminal',
    title: 'Terminal',
    icon: TerminalIcon,
    component: TerminalPane,
    contextMenuActions: (paneId) => [
      { label: 'Copy', shortcut: '\u2318C', action: () => {
        window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'copy' } }))
      }},
      { label: 'Paste', shortcut: '\u2318V', action: () => {
        window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'paste' } }))
      }},
      { label: 'Clear Screen', action: () => {
        window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'clear' } }))
      }},
    ],
  })
}

export { useTerminalSettings } from './settings-store'
export type { RendererChoice, FontPresetKey, FontHintTarget } from './settings-store'
export type { ShaderPreset } from './shaders'
export type { DemoKind } from './demos'
export { GHOSTTY_VERSION } from './wasm/embedded'
export { paneMeta } from './session-meta'
