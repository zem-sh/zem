import {
  Terminal,
  createWebSocketPtyTransport,
  type PtyTransport,
  type TerminalFontSource,
} from '@maal/terminal/internal'

import { getBuiltinTheme, type GhosttyTheme } from '@maal/theme'

import { useEffect, useRef, useCallback } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { createDemoController } from './terminal-demos'
import { shaderStagesForPresets } from './terminal-shaders'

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
import { useTerminalSettings } from '@/store/terminal-settings-store'
import { useTilingStore } from '@/store/tiling-store'

type FontPresetKey = 'fira-code' | 'jetbrains'

const FONT_URL_FIRA_CODE = '/playground/public/fonts/FiraCode-Regular.ttf'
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

interface TerminalPaneProps {
  id: number
  isFocused: boolean
}

export function TerminalPane({ id, isFocused }: TerminalPaneProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const demoRef = useRef<ReturnType<typeof createDemoController> | null>(null)
  const resizeRafRef = useRef(0)
  const ptyTransportRef = useRef<PtyTransport | null>(null)
  const focusPaneById = useTilingStore(s => s.focusPaneById)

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

  const handlePointerDown = useCallback(() => focusPaneById(id), [id, focusPaneById])

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const onPointerDown = () => handlePointerDown()
    el.addEventListener('pointerdown', onPointerDown, { capture: true })
    return () => el.removeEventListener('pointerdown', onPointerDown, { capture: true })
  }, [handlePointerDown])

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
      },
    })
    terminalRef.current = r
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
      r.focus()
    })()

    invoke<number>('get_pty_port').then(port => {
      if (disposed) return
      if (port > 0) {
        r.connectPty(`ws://127.0.0.1:${port}/pty`)
      }
    }).catch(() => { /* PTY server not available */ })

    return () => {
      disposed = true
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
    if (!isFocused) return
    terminalRef.current?.focus()
  }, [isFocused])

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail.paneId !== id) return
      const app = terminalRef.current
      if (!app) return
      if (detail.action === 'clear') {
        app.clearScreen()
      } else if (detail.action === 'copy') {
        app.copySelectionToClipboard()
      } else if (detail.action === 'paste') {
        app.pasteFromClipboard()
      }
    }
    window.addEventListener('pane-action', handler)
    return () => window.removeEventListener('pane-action', handler)
  }, [id])

  useEffect(() => {
    window.addEventListener('resize', queueResize)
    return () => window.removeEventListener('resize', queueResize)
  }, [queueResize])

  return <div ref={rootRef} className="w-full h-full" />
}
