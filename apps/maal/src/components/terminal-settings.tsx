import { useCallback } from 'react'
import { Minus, Plus } from 'lucide-react'
import { useTerminalSettings, type RendererChoice, type FontPresetKey, type FontHintTarget } from '@/store/terminal-settings-store'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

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
    <>
    <div className="space-y-2">
      <h1 className="text-muted-foreground p-3 text-[11px]">TERMINAL</h1>
      <div className="bg-card border border-border p-2 rounded-xl space-y-3">
        <div className="flex p-2 justify-between items-center">
          <div>
            <h2 className="text-xs font-semibold">Renderer</h2>
            <span className="text-xs text-muted-foreground">WebGPU / WebGL2 / Auto</span>
          </div>
          <Select value={s.renderer} onValueChange={v => s.setRenderer(v as RendererChoice)}>
            <SelectTrigger className="w-45">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Auto</SelectItem>
              <SelectItem value="webgpu">WebGPU</SelectItem>
              <SelectItem value="webgl2">WebGL2</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Separator className="my-1" />
        <div className="flex p-2 justify-between items-center">
          <div>
            <h2 className="text-xs font-semibold">Font Size</h2>
            <span className="text-xs text-muted-foreground">Terminal text size (10-64)</span>
          </div>
          <div className="flex items-center w-45 h-8 border border-input rounded-lg overflow-hidden bg-transparent">
            <button className="flex items-center justify-center size-7 text-muted-foreground hover:bg-accent cursor-pointer shrink-0" onClick={() => s.setFontSize(Math.max(10, s.fontSize - 1))}><Minus size={14} /></button>
            <Input
              type="number"
              min={10}
              max={64}
              step={1}
              value={s.fontSize}
              onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) s.setFontSize(Math.max(10, Math.min(64, Math.round(v)))) }}
              className="flex-1 h-full text-center border-0 rounded-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [&:focus-visible]:ring-0"
            />
            <button className="flex items-center justify-center size-7 text-muted-foreground hover:bg-accent cursor-pointer shrink-0" onClick={() => s.setFontSize(Math.min(64, s.fontSize + 1))}><Plus size={14} /></button>
          </div>
        </div>
        <Separator className="my-1" />
        <div className="flex p-2 justify-between items-center">
          <div>
            <h2 className="text-xs font-semibold">Font Family</h2>
            <span className="text-xs text-muted-foreground">Base monospace font</span>
          </div>
          <Select value={s.fontFamily} onValueChange={v => s.setFontFamily(v as FontPresetKey)}>
            <SelectTrigger className="w-45">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="fira-code">Fira Code</SelectItem>
              <SelectItem value="jetbrains">JetBrains Mono</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Separator className="my-1" />
        <div className="flex p-2 justify-between items-center">
          <div>
            <h2 className="text-xs font-semibold">Ligatures</h2>
            <span className="text-xs text-muted-foreground">Enable font ligatures</span>
          </div>
          <Select value={s.ligatures ? 'on' : 'off'} onValueChange={v => s.setLigatures(v === 'on')}>
            <SelectTrigger className="w-45">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="on">On</SelectItem>
              <SelectItem value="off">Off</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Separator className="my-1" />
        <div className="flex p-2 justify-between items-center">
          <div>
            <h2 className="text-xs font-semibold">Font Hinting</h2>
            <span className="text-xs text-muted-foreground">Enable font hinting</span>
          </div>
          <Select
            value={s.fontHinting ? 'on' : 'off'}
            onValueChange={v => { s.setFontHinting(v === 'on'); if (v !== 'on') s.setFontHintTarget('auto') }}
          >
            <SelectTrigger className="w-45">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="off">Off</SelectItem>
              <SelectItem value="on">On</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Separator className="my-1" />
        <div className="flex p-2 justify-between items-center">
          <div>
            <h2 className="text-xs font-semibold">Hint Target</h2>
            <span className="text-xs text-muted-foreground">Auto / Light / Normal</span>
          </div>
          <Select
            value={s.fontHintTarget}
            onValueChange={v => s.setFontHintTarget(v as FontHintTarget)}
            disabled={!s.fontHinting}
          >
            <SelectTrigger className="w-45">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Auto</SelectItem>
              <SelectItem value="light">Light</SelectItem>
              <SelectItem value="normal">Normal</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Separator className="my-1" />
        <div className="flex p-2 justify-between items-center">
          <div>
            <h2 className="text-xs font-semibold">Local Font</h2>
            <span className="text-xs text-muted-foreground">Override with a system font</span>
          </div>
          <div className="flex gap-2 items-center">
            <Select
              value={s.selectedLocalFont ? `local:${s.selectedLocalFont}` : 'none'}
              onValueChange={v => {
                const value = String(v)
                if (value === 'none') { s.setSelectedLocalFont(''); return }
                const name = value.slice(6)
                s.setSelectedLocalFont(name)
                if (!s.localFontOptions.includes(name)) {
                  s.setLocalFontOptions([...s.localFontOptions, name])
                }
              }}
              disabled={!supportsLocalFonts}
            >
              <SelectTrigger className="w-45">
                <SelectValue placeholder="None" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                {s.localFontOptions.map(f => (
                  <SelectItem key={f} value={`local:${f}`}>{f}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <button
              onClick={detectLocalFonts}
              disabled={!supportsLocalFonts}
              className="text-xs px-2 py-1.5 border border-border rounded-lg bg-background text-foreground hover:bg-accent disabled:opacity-50 cursor-pointer"
            >
              Detect
            </button>
          </div>
        </div>
        {s.fontHint && <div className="text-[11px] text-muted-foreground px-2">{s.fontHint}</div>}
        <Separator className="my-1" />
        <div className="flex p-2 justify-between items-center">
          <div>
            <h2 className="text-xs font-semibold">Mouse Mode</h2>
            <span className="text-xs text-muted-foreground">Terminal mouse tracking</span>
          </div>
          <Select value={s.mouseMode} onValueChange={v => s.setMouseMode(v as 'auto' | 'on' | 'off')}>
            <SelectTrigger className="w-45">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Auto</SelectItem>
              <SelectItem value="on">On</SelectItem>
              <SelectItem value="off">Off</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
    </div>
    <div className="space-y-2">
      <h1 className="text-muted-foreground p-3 text-[11px]">SHADERS</h1>
      <div className="bg-card border border-border p-2 rounded-xl space-y-3">
        {([
          ['scanline', 'Scanline', 'CRT scanline effect'],
          ['aurora', 'Aurora', 'Aurora borealis effect'],
          ['crt-lite', 'CRT Lite', 'CRT vignette + mask'],
          ['mono-green', 'Mono Green', 'Monochrome green tint'],
        ] as const).map(([key, label, desc]) => (
          <div key={key} className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">{label}</h2>
              <span className="text-xs text-muted-foreground">{desc}</span>
            </div>
            <Button
              variant={s.activeShaders.includes(key) ? 'default' : 'outline'}
              className="w-45 h-8"
              onClick={() => s.toggleShader(key)}
            >
              {s.activeShaders.includes(key) ? 'On' : 'Off'}
            </Button>
          </div>
        ))}
      </div>
    </div>
    </>
  )
}
