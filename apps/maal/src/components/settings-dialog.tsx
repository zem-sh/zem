import { useTheme } from '@/components/theme-provider'
import { themes } from '@maal/theme'
import { Separator } from '@/components/ui/separator'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { useTilingStore } from '@/store/tiling-store'
import { TerminalSettings } from '@/components/terminal-settings'
import { useSettingsStore } from '@/store/settings-store'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { GHOSTTY_VERSION } from '@maal/terminal-pane'
import { HexColorPicker } from 'react-colorful'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

export function SettingsDialog() {
  const open = useSettingsStore(s => s.open)
  const setOpen = useSettingsStore(s => s.setOpen)
  const tab = useSettingsStore(s => s.tab)
  const setTab = useSettingsStore(s => s.setTab)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-200 h-[50vh] overflow-hidden flex flex-col p-0 gap-0 bg-background">
        <DialogTitle className="sr-only">Settings</DialogTitle>
        <Tabs value={tab} onValueChange={setTab} className="flex-1 flex flex-col overflow-hidden p-2">
          <div className="flex items-center justify-between shrink-0">
            <TabsList>
              <TabsTrigger value="general">General</TabsTrigger>
              <TabsTrigger value="keybindings">Keybindings</TabsTrigger>
              <TabsTrigger value="about">About</TabsTrigger>
            </TabsList>
          </div>
          <div className="flex-1 overflow-auto scrollbar-none">
            <TabsContent value="general">
              <GeneralSettings />
            </TabsContent>
            <TabsContent value="keybindings">
              <KeybindingsSettings />
            </TabsContent>
            <TabsContent value="about">
              <AboutSettings />
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}

const pctLabels: Record<string, string> = {
  '0': '0%', '25': '25%', '50': '50%', '75': '75%', '100': '100%',
}
const filterLabels: Record<string, string> = { off: 'Off', on: 'On' }
const paddingLabels: Record<string, string> = { '0': 'Compact', '2': 'Normal', '3': 'Space' }
const radiusLabels: Record<string, string> = { '0': 'None', '8': 'Normal', '12': 'Large' }
const borderSizeLabels: Record<string, string> = { '0': 'None', '1': 'Thin', '2': 'Normal', '3': 'Thick' }

function ColorPicker({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  return (
    <Popover>
      <PopoverTrigger >
        <button
          className="size-7 rounded-lg border border-white/20 cursor-pointer transition-transform hover:scale-105"
          style={{ background: value }}
        />
      </PopoverTrigger>
      <PopoverContent className="w-fit p-0" side="bottom" align="end" sideOffset={8}>
        <HexColorPicker color={value} onChange={onChange} />
      </PopoverContent>
    </Popover>
  )
}

function GeneralSettings() {
  const { theme, setTheme, themeVariant, setThemeVariant } = useTheme()
  const paddingValue = useTilingStore(s => s.padding)
  const borderRadius = useTilingStore(s => s.borderRadius)
  const borderSize = useTilingStore(s => s.borderSize)
  const backgroundTransparency = useTilingStore(s => s.backgroundTransparency)
  const backdropFilter = useTilingStore(s => s.backdropFilter)
  const noiseAmount = useTilingStore(s => s.noiseAmount)
  const activePaneOpacity = useTilingStore(s => s.activePaneOpacity)
  const inactivePaneOpacity = useTilingStore(s => s.inactivePaneOpacity)
  const activeBorderColor = useTilingStore(s => s.activeBorderColor)
  const inactiveBorderColor = useTilingStore(s => s.inactiveBorderColor)

  return (
    <div className="space-y-2">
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
              <h2 className="text-xs font-semibold">Layout</h2>
              <span className="text-xs text-muted-foreground">Pane spacing density</span>
            </div>
            <Select value={String(paddingValue)} onValueChange={v => useTilingStore.getState().setPadding(Number(v))}>
              <SelectTrigger className="w-45">
                <SelectValue>{paddingLabels[String(paddingValue)]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="0">Compact</SelectItem>
                  <SelectItem value="2">Normal</SelectItem>
                  <SelectItem value="3">Space</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Border Radius</h2>
              <span className="text-xs text-muted-foreground">Pane corner rounding</span>
            </div>
            <Select value={String(borderRadius)} onValueChange={v => useTilingStore.getState().setBorderRadius(Number(v))}>
              <SelectTrigger className="w-45">
                <SelectValue>{radiusLabels[String(borderRadius)]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="0">None</SelectItem>
                  <SelectItem value="8">Normal</SelectItem>
                  <SelectItem value="12">Large</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Border Size</h2>
              <span className="text-xs text-muted-foreground">Pane border width</span>
            </div>
            <Select value={String(borderSize)} onValueChange={v => useTilingStore.getState().setBorderSize(Number(v))}>
              <SelectTrigger className="w-45">
                <SelectValue>{borderSizeLabels[String(borderSize)]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="0">None</SelectItem>
                  <SelectItem value="1">Thin</SelectItem>
                  <SelectItem value="2">Normal</SelectItem>
                  <SelectItem value="3">Thick</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Active Border Color</h2>
              <span className="text-xs text-muted-foreground">Border color of focused pane</span>
            </div>
            <ColorPicker value={activeBorderColor} onChange={v => useTilingStore.getState().setActiveBorderColor(v)} />
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Inactive Border Color</h2>
              <span className="text-xs text-muted-foreground">Border color of unfocused panes</span>
            </div>
            <ColorPicker value={inactiveBorderColor} onChange={v => useTilingStore.getState().setInactiveBorderColor(v)} />
          </div>
        </div>
      </div>
      <div>
        <h1 className="text-muted-foreground p-3 text-[11px]">APPEARANCE</h1>
        <div className="bg-card border border-border p-2 rounded-xl space-y-3">
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Background Transparency</h2>
              <span className="text-xs text-muted-foreground">Pane background opacity</span>
            </div>
            <Select value={String(backgroundTransparency)} onValueChange={v => useTilingStore.getState().setBackgroundTransparency(Number(v))}>
              <SelectTrigger className="w-45">
                <SelectValue>{pctLabels[String(backgroundTransparency)]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="0">0%</SelectItem>
                  <SelectItem value="25">25%</SelectItem>
                  <SelectItem value="50">50%</SelectItem>
                  <SelectItem value="75">75%</SelectItem>
                  <SelectItem value="100">100%</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Backdrop Filter</h2>
              <span className="text-xs text-muted-foreground">Glass blur effect behind panes</span>
            </div>
            <Select value={backdropFilter ? 'on' : 'off'} onValueChange={v => useTilingStore.getState().setBackdropFilter(v === 'on')}>
              <SelectTrigger className="w-45">
                <SelectValue>{filterLabels[backdropFilter ? 'on' : 'off']}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="off">Off</SelectItem>
                  <SelectItem value="on">On</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Noise Amount</h2>
              <span className="text-xs text-muted-foreground">Grain texture overlay intensity</span>
            </div>
            <div className="flex items-center gap-3 w-45">
              <Slider
                value={[noiseAmount]}
                onValueChange={(v: number | readonly number[]) => useTilingStore.getState().setNoiseAmount(Array.isArray(v) ? v[0] : v)}
                min={0}
                max={30}
              />
              <span className="text-xs text-muted-foreground w-8 text-right">{noiseAmount}%</span>
            </div>
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Active Pane Opacity</h2>
              <span className="text-xs text-muted-foreground">Opacity of the focused pane</span>
            </div>
            <div className="flex items-center gap-3 w-45">
              <Slider
                value={[activePaneOpacity]}
                onValueChange={(v: number | readonly number[]) => useTilingStore.getState().setActivePaneOpacity(Array.isArray(v) ? v[0] : v)}
                min={0}
                max={100}
              />
              <span className="text-xs text-muted-foreground w-8 text-right">{activePaneOpacity}%</span>
            </div>
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Inactive Pane Opacity</h2>
              <span className="text-xs text-muted-foreground">Opacity of unfocused panes</span>
            </div>
            <div className="flex items-center gap-3 w-45">
              <Slider
                value={[inactivePaneOpacity]}
                onValueChange={(v: number | readonly number[]) => useTilingStore.getState().setInactivePaneOpacity(Array.isArray(v) ? v[0] : v)}
                min={0}
                max={100}
              />
              <span className="text-xs text-muted-foreground w-8 text-right">{inactivePaneOpacity}%</span>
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
    <div className="space-y-3">
      <h2 className="text-lg font-semibold mb-4">About</h2>
      <div className="text-sm text-muted-foreground space-y-1">
        <p>maal v0.1.0</p>
        <p>Ghostty {GHOSTTY_VERSION}</p>
      </div>
    </div>
  )
}
