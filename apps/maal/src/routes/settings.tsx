import { createFileRoute, useNavigate, useSearch } from '@tanstack/react-router'
import { useTheme } from '@/components/theme-provider'
import { themes } from '@maal/theme'
import { ArrowLeft, Minus, Plus, RefreshCw } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTilingStore } from '@/store/tiling-store'
import { TerminalSettings } from '@/components/terminal-settings'

export const Route = createFileRoute('/settings')({
  validateSearch: (search: Record<string, unknown>) => ({
    tab: (search.tab as string) || 'general',
  }),
  component: SettingsPage,
})

function SettingsPage() {
  const { tab } = useSearch({ from: Route.id })

  const content = {
    general: <GeneralSettings />,
    keybindings: <KeybindingsSettings />,
    about: <AboutSettings />,
  }[tab as string] || <GeneralSettings />

  return (
    <div className="flex-1 p-2 overflow-auto">
      {content}
    </div>
  )
}

function GeneralSettings() {
  const { theme, setTheme, themeVariant, setThemeVariant } = useTheme()
  const navigate = useNavigate()
  const padding = useTilingStore(s => s.padding) * 4
  const paneGap = useTilingStore(s => s.paneGap) * 4
  const borderRadius = useTilingStore(s => s.borderRadius)

  return (
    <div className=" space-y-2">
      <div className='flex h-9 gap-2'>
        <div className='flex-1 flex gap-2'>
          <Button onClick={() => navigate({ to: '/' })} className='h-full aspect-square border-border border bg-card rounded-xl' variant={"ghost"}>
            <ArrowLeft />
          </Button>
          <h1 className="h-full text-xs flex-1 px-4 bg-card border border-border rounded-xl flex items-center">Settings</h1>
        </div>
        <Button className='h-full aspect-square rounded-xl border border-border bg-card' variant="ghost">
          <RefreshCw />
          <span className='sr-only'>defualt settings</span>
        </Button>
      </div>
      <div>
        <h1 className='text-muted-foreground p-3 text-[11px]'>GENERAL</h1>
        <div className='bg-card border border-border p-2 rounded-xl'>
          <div className='flex p-2 justify-between items-center'>
            <div className=''>
              <h2 className="text-xs font-semibold">Theme</h2>
              <span className="text-xs text-muted-foreground">
                Choose how T3 Code looks across the app.
              </span>
            </div>
            <div className="flex gap-3">
              <Select value={theme} onValueChange={(value) => setTheme(value as any)}>
                <SelectTrigger className="w-45">
                  <SelectValue placeholder="Theme" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="light">Light</SelectItem>
                    <SelectItem value="dark">Dark</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>
          <Separator className='my-2' />
          <div className='flex p-2 justify-between items-center'>
            <div className=''>
              <h2 className="text-xs font-semibold">Colors</h2>
              <span className="text-xs text-muted-foreground">
                Choose color styles for to have something.
              </span>
            </div>
            <div className="flex gap-3">
              <Select value={themeVariant} onValueChange={(value) => setThemeVariant(value as any)}>
                <SelectTrigger className="w-45">
                  <SelectValue placeholder="Colors" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {themes.map(t => {
                      const preview = t.colors[theme === 'light' ? 'light' : 'dark']
                      return (
                        <SelectItem
                          value={t.id}
                          key={t.id}
                          onClick={() => setThemeVariant(t.id)}
                        >
                          <div className="flex gap-1">
                            <span
                              className="size-4 rounded-full border border-white/10"
                              style={{ background: preview['--primary'] }}
                            />
                            <span
                              className="size-4 rounded-full border border-white/10"
                              style={{ background: preview['--accent'] }}
                            />
                            <span
                              className="size-4 rounded-full border border-white/10"
                              style={{ background: preview['--background'] }}
                            />
                            <span
                              className="size-4 rounded-full border border-white/10"
                              style={{ background: preview['--muted'] }}
                            />
                          </div>
                          <span className="text-sm font-medium">{t.name}</span>
                        </SelectItem>
                      )
                    })}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          </div>
        </div>
      </div>
      <div>
        <h1 className="text-muted-foreground p-3 text-[11px]">LAYOUT</h1>
        <div className="bg-card border border-border p-2 rounded-xl space-y-3">
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Padding</h2>
              <span className="text-xs text-muted-foreground">Space around panes (px)</span>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon-sm" onClick={() => useTilingStore.getState().setPadding(Math.max(0, Math.round(padding / 4) - 1))}><Minus /></Button>
              <Input
                type="number"
                min={0}
                max={32}
                step={4}
                value={padding}
                onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) useTilingStore.getState().setPadding(Math.max(0, Math.min(8, Math.round(v / 4)))) }}
                className="w-16 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <Button variant="outline" size="icon-sm" onClick={() => useTilingStore.getState().setPadding(Math.min(8, Math.round(padding / 4) + 1))}><Plus /></Button>
            </div>
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Pane Gap</h2>
              <span className="text-xs text-muted-foreground">Space between panes (px)</span>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon-sm" onClick={() => useTilingStore.getState().setPaneGap(Math.max(0, Math.round(paneGap / 4) - 1))}><Minus /></Button>
              <Input
                type="number"
                min={0}
                max={16}
                step={4}
                value={paneGap}
                onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) useTilingStore.getState().setPaneGap(Math.max(0, Math.min(4, Math.round(v / 4)))) }}
                className="w-16 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <Button variant="outline" size="icon-sm" onClick={() => useTilingStore.getState().setPaneGap(Math.min(4, Math.round(paneGap / 4) + 1))}><Plus /></Button>
            </div>
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Border Radius</h2>
              <span className="text-xs text-muted-foreground">Pane corner rounding (px)</span>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon-sm" onClick={() => useTilingStore.getState().setBorderRadius(Math.max(0, borderRadius - 1))}><Minus /></Button>
              <Input
                type="number"
                min={0}
                max={24}
                step={1}
                value={borderRadius}
                onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) useTilingStore.getState().setBorderRadius(Math.max(0, Math.min(24, Math.round(v)))) }}
                className="w-16 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <Button variant="outline" size="icon-sm" onClick={() => useTilingStore.getState().setBorderRadius(Math.min(24, borderRadius + 1))}><Plus /></Button>
            </div>
          </div>
        </div>
      </div>
      <TerminalSettings />
    </div >
  )
}

function KeybindingsSettings() {
  return (
    <div>
      <h2 className="text-lg font-semibold mb-4">Keybindings</h2>
      <p className="text-muted-foreground">Keybinding settings coming soon.</p>
    </div>
  )
}

function AboutSettings() {
  return (
    <div>
      <h2 className="text-lg font-semibold mb-4">About</h2>
      <p className="text-muted-foreground">Version 0.1.0</p>
    </div>
  )
}
