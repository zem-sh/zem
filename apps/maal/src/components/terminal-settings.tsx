import { useCallback } from 'react'
import { useTerminalSettings, type RendererChoice, type FontPresetKey, type FontHintTarget } from '@/store/terminal-settings-store'
import { type ShaderPreset } from '@/components/pane-views/terminal-shaders'
import { type DemoKind } from '@/components/pane-views/terminal-demos'
import { Separator } from '@/components/ui/separator'

export function TerminalSettings() {
  const s = useTerminalSettings()

  const supportsLocalFonts = typeof window !== 'undefined' && 'queryLocalFonts' in window

  const detectLocalFonts = useCallback(async () => {
    if (!supportsLocalFonts) {
      s.setFontHint('Local font picker is not supported in this browser.')
      return
    }
    try {
      const fonts = await (window as any).queryLocalFonts()
      const seen = new Set<string>()
      const detected: string[] = []
      for (const f of fonts) {
        const family = String(f.family ?? '').trim()
        if (!family || seen.has(family.toLowerCase())) continue
        seen.add(family.toLowerCase())
        detected.push(family)
      }
      s.setLocalFontOptions(detected)
      s.setFontHint(`Detected ${detected.length} local font families.`)
    } catch {
      s.setFontHint('Local font access denied or unavailable.')
    }
  }, [supportsLocalFonts, s])

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-muted-foreground p-3 text-[11px]">TERMINAL</h1>
        <div className="bg-card border border-border p-2 rounded-xl space-y-3">
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Renderer</h2>
              <span className="text-xs text-muted-foreground">WebGPU / WebGL2 / Auto</span>
            </div>
            <select
              value={s.renderer}
              onChange={e => s.setRenderer(e.target.value as RendererChoice)}
              className="text-xs px-2 py-1 border border-border rounded bg-background text-foreground outline-none focus:border-primary w-32"
            >
              <option value="auto">Auto</option>
              <option value="webgpu">WebGPU</option>
              <option value="webgl2">WebGL2</option>
            </select>
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Font Size</h2>
              <span className="text-xs text-muted-foreground">Terminal text size (10-64)</span>
            </div>
            <input
              type="number"
              min={10}
              max={64}
              step={1}
              value={s.fontSize}
              onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) s.setFontSize(v) }}
              className="text-xs px-2 py-1 border border-border rounded bg-background text-foreground outline-none focus:border-primary w-20"
            />
          </div>
        </div>
      </div>

      <div>
        <h1 className="text-muted-foreground p-3 text-[11px]">CONNECTION</h1>
        <div className="bg-card border border-border p-2 rounded-xl space-y-3">
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">PTY URL</h2>
              <span className="text-xs text-muted-foreground">WebSocket endpoint</span>
            </div>
            <input
              type="text"
              value={s.ptyUrl}
              onChange={e => s.setPtyUrl(e.target.value)}
              className="text-xs px-2 py-1 border border-border rounded bg-background text-foreground outline-none focus:border-primary w-48"
            />
          </div>
        </div>
      </div>

      <div>
        <h1 className="text-muted-foreground p-3 text-[11px]">APPEARANCE</h1>
        <div className="bg-card border border-border p-2 rounded-xl space-y-3">
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Font Family</h2>
              <span className="text-xs text-muted-foreground">Base monospace font</span>
            </div>
            <select
              value={s.fontFamily}
              onChange={e => s.setFontFamily(e.target.value as FontPresetKey)}
              className="text-xs px-2 py-1 border border-border rounded bg-background text-foreground outline-none focus:border-primary w-32"
            >
              <option value="fira-code">Fira Code</option>
              <option value="jetbrains">JetBrains Mono</option>
            </select>
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Ligatures</h2>
              <span className="text-xs text-muted-foreground">Enable font ligatures</span>
            </div>
            <select
              value={s.ligatures ? 'on' : 'off'}
              onChange={e => s.setLigatures(e.target.value === 'on')}
              className="text-xs px-2 py-1 border border-border rounded bg-background text-foreground outline-none focus:border-primary w-20"
            >
              <option value="on">On</option>
              <option value="off">Off</option>
            </select>
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Font Hinting</h2>
              <span className="text-xs text-muted-foreground">Enable font hinting</span>
            </div>
            <select
              value={s.fontHinting ? 'on' : 'off'}
              onChange={e => { s.setFontHinting(e.target.value === 'on'); if (e.target.value !== 'on') s.setFontHintTarget('auto') }}
              className="text-xs px-2 py-1 border border-border rounded bg-background text-foreground outline-none focus:border-primary w-20"
            >
              <option value="off">Off</option>
              <option value="on">On</option>
            </select>
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Hint Target</h2>
              <span className="text-xs text-muted-foreground">Auto / Light / Normal</span>
            </div>
            <select
              value={s.fontHintTarget}
              onChange={e => s.setFontHintTarget(e.target.value as FontHintTarget)}
              className="text-xs px-2 py-1 border border-border rounded bg-background text-foreground outline-none focus:border-primary w-20"
              disabled={!s.fontHinting}
            >
              <option value="auto">Auto</option>
              <option value="light">Light</option>
              <option value="normal">Normal</option>
            </select>
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Local Font</h2>
              <span className="text-xs text-muted-foreground">Override with a system font</span>
            </div>
            <div className="flex gap-2 items-center">
              <select
                value={s.selectedLocalFont ? `local:${encodeURIComponent(s.selectedLocalFont)}` : ''}
                onChange={e => {
                  const val = e.target.value
                  if (!val) s.setSelectedLocalFont('')
                  else if (val.startsWith('local:')) s.setSelectedLocalFont(decodeURIComponent(val.slice(6)).trim().toLowerCase())
                  else s.setSelectedLocalFont('')
                }}
                className="text-xs px-2 py-1 border border-border rounded bg-background text-foreground outline-none focus:border-primary w-36"
                disabled={!supportsLocalFonts}
              >
                <option value="">None</option>
                {s.localFontOptions.map(f => (
                  <option key={f} value={`local:${encodeURIComponent(f)}`}>{f}</option>
                ))}
              </select>
              <button
                onClick={detectLocalFonts}
                disabled={!supportsLocalFonts}
                className="text-xs px-2 py-1 border border-border rounded bg-background text-foreground hover:bg-accent disabled:opacity-50"
              >
                Detect
              </button>
            </div>
          </div>
          {s.fontHint && <div className="text-[11px] text-muted-foreground px-2">{s.fontHint}</div>}
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Theme</h2>
              <span className="text-xs text-muted-foreground">Terminal color scheme</span>
            </div>
            <div className="flex gap-2 items-center">
              <select
                value={s.activeTheme}
                onChange={e => s.setActiveTheme(e.target.value)}
                className="text-xs px-2 py-1 border border-border rounded bg-background text-foreground outline-none focus:border-primary w-36"
              >
                <option value="">Default</option>
                {s.themeNames.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
              <label className="relative overflow-hidden inline-flex cursor-pointer">
                <input
                  type="file"
                  accept=".conf,.theme,.txt"
                  className="absolute inset-0 opacity-0 cursor-pointer"
                  onChange={e => { const f = e.target.files?.[0]; if (f) { /* theme upload handled by terminal pane via file */ } e.target.value = '' }}
                />
                <span className="text-xs px-2 py-1 border border-border rounded bg-background text-foreground hover:bg-accent">Upload</span>
              </label>
            </div>
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Mouse Mode</h2>
              <span className="text-xs text-muted-foreground">Terminal mouse tracking</span>
            </div>
            <select
              value={s.mouseMode}
              onChange={e => s.setMouseMode(e.target.value as 'auto' | 'on' | 'off')}
              className="text-xs px-2 py-1 border border-border rounded bg-background text-foreground outline-none focus:border-primary w-20"
            >
              <option value="auto">Auto</option>
              <option value="on">On</option>
              <option value="off">Off</option>
            </select>
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Shader</h2>
              <span className="text-xs text-muted-foreground">Post-processing effect</span>
            </div>
            <select
              value={s.shaderPreset}
              onChange={e => s.setShaderPreset(e.target.value as ShaderPreset)}
              className="text-xs px-2 py-1 border border-border rounded bg-background text-foreground outline-none focus:border-primary w-28"
            >
              <option value="none">None</option>
              <option value="scanline">Scanline</option>
              <option value="aurora">Aurora</option>
              <option value="crt-lite">CRT Lite</option>
              <option value="mono-green">Mono Green</option>
            </select>
          </div>
        </div>
      </div>

      <div>
        <h1 className="text-muted-foreground p-3 text-[11px]">DEMO</h1>
        <div className="bg-card border border-border p-2 rounded-xl space-y-3">
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Demo</h2>
              <span className="text-xs text-muted-foreground">Run a terminal demo</span>
            </div>
            <div className="flex gap-2 items-center">
              <select
                value={s.demoKind}
                onChange={e => s.setDemoKind(e.target.value as DemoKind)}
                className="text-xs px-2 py-1 border border-border rounded bg-background text-foreground outline-none focus:border-primary w-28"
              >
                <option value="basic">Basics</option>
                <option value="palette">Palette</option>
                <option value="unicode">Unicode</option>
                <option value="anim">Animation</option>
              </select>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
