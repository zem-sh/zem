import {
  Terminal,
  createWebSocketPtyTransport,
  type PtyTransport,
  type TerminalFontSource,
  type TerminalManagedAppPane,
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
  const paneRef = useRef<TerminalManagedAppPane | null>(null)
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
      const p = paneRef.current
      if (p) p.app.updateSize(true)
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
    const setPaused = (value: boolean) => {
      const p = paneRef.current
      if (!p) return
      p.paused = value
      p.app.setPaused(value)
    }

    const r = new Terminal({
      root: el,
      createInitialPane: false,
      autoInit: false,
      paneStyles: { inactivePaneOpacity: 1.0 },
      appOptions: () => ({
        renderer,
        fontSize,
        ligatures,
        fontHinting,
        fontHintTarget,
        fontSizeMode: 'em' as const,
        alphaBlending: 'native' as const,
        fontSources: buildFontSourcesForSelection(fontFamily, selectedLocalFont),
        ptyTransport: getAdaptivePtyTransport(),
      }),
      onPaneCreated: (pane) => {
        paneRef.current = pane
        pane.paused = false
        pane.setPaused = setPaused
        demoRef.current = createDemoController(pane.app)
        pane.app.setMouseMode(mouseMode)
        void (async () => {
          await pane.app.init()
          if (activeTheme) {
            const theme = getBuiltinTheme(activeTheme)
            if (theme) {
              patchCardBg(theme, activeTheme)
              pane.app.applyTheme(theme, activeTheme)
            }
          }
          await new Promise(r => requestAnimationFrame(() => r(undefined)))
          pane.app.updateSize(true)
          pane.canvas.focus({ preventScroll: true })
        })()
      },
      onPaneClosed: () => {
        demoRef.current?.stop()
        paneRef.current = null
      },
      onLayoutChanged: () => queueResize(),
    })
    terminalRef.current = r
    const firstPane = r.createInitialPane({ focus: true })
    paneRef.current = firstPane
    r.setShaderStages(shaderStagesForPresets(activeShaders))

    invoke<number>('get_pty_port').then(port => {
      if (port > 0) {
        r.getActivePane()?.app.connectPty(`ws://127.0.0.1:${port}/pty`)
      }
    }).catch(() => { /* PTY server not available */ })

    return () => {
      demoRef.current?.stop()
      r.destroy()
      ptyTransportRef.current?.destroy?.()
      terminalRef.current = null
      paneRef.current = null
    }
  }, [id])

  useEffect(() => {
    const p = paneRef.current
    if (!p) return
    p.app.setRenderer(renderer)
  }, [renderer])

  useEffect(() => {
    const p = paneRef.current
    if (!p) return
    p.app.setFontSize(fontSize)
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
    const p = paneRef.current
    if (!p) return
    p.app.setLigatures(ligatures)
    p.app.setFontHintTarget(fontHintTarget)
    p.app.setFontHinting(fontHinting)
  }, [ligatures, fontHintTarget, fontHinting])

  useEffect(() => {
    const p = paneRef.current
    if (!p) return
    if (!activeTheme) { p.app.resetTheme(); return }
    const theme = getBuiltinTheme(activeTheme)
    if (!theme) return
    try {
      patchCardBg(theme, activeTheme)
      p.app.applyTheme(theme, activeTheme)
    } catch { /* ignore */ }
  }, [activeTheme])

  useEffect(() => {
    const p = paneRef.current
    if (!p) return
    p.app.setMouseMode(mouseMode)
  }, [mouseMode])

  useEffect(() => {
    const r = terminalRef.current
    if (!r) return
    r.setShaderStages(shaderStagesForPresets(activeShaders))
  }, [activeShaders])

  useEffect(() => {
    if (!isFocused) return
    const p = paneRef.current
    if (p) p.canvas.focus({ preventScroll: true })
  }, [isFocused])

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail.paneId !== id) return
      const app = paneRef.current?.app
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
