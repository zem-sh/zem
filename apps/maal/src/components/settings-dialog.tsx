import { useTheme } from '@/components/theme-provider'
import { listBuiltinThemeNames } from '@maal/terminal'
import { useTerminalSettings } from '@maal/terminal-pane'
import { Separator } from '@/components/ui/separator'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { useTilingStore } from '@/store/tiling-store'
import { TerminalSettings } from '@/components/terminal-settings'
import { useSettingsStore } from '@/store/settings-store'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { GHOSTTY_VERSION } from '@maal/terminal-pane'
import { ColorPicker, ColorPickerTrigger, ColorPickerContent, ColorPickerArea, ColorPickerHueSlider, ColorPickerAlphaSlider, ColorPickerSwatch, ColorPickerEyeDropper, ColorPickerFormatSelect, ColorPickerInput } from '@/components/ui/color-picker'
import { Button } from '@/components/ui/button'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { getKeybindingGroups } from '@/lib/keybindings'

const terminalThemeNames = listBuiltinThemeNames()

const settingsNav = [
  { value: 'general', label: 'General' },
  { value: 'keybindings', label: 'Keybindings' },
  { value: 'about', label: 'About' },
]

export function SettingsDialog() {
  const open = useSettingsStore(s => s.open)
  const setOpen = useSettingsStore(s => s.setOpen)
  const tab = useSettingsStore(s => s.tab)
  const setTab = useSettingsStore(s => s.setTab)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-6xl h-[50vh] overflow-hidden flex p-0 gap-0 bg-playground">
        <DialogTitle className="sr-only">Settings</DialogTitle>
        <nav className="w-60 shrink-0 border-r border-border flex flex-col gap-1 bg-background">
          <div className="px-3 py-4 border-b border-border">
            <h2 className="text-xs font-semibold text-foreground truncate">Settings</h2>
          </div>
          {settingsNav.map(item => (
            <button
              key={item.value}
              onClick={() => setTab(item.value)}
              className={`text-left text-xs px-3 py-2 rounded-lg transition-colors cursor-pointer ${tab === item.value
                ? 'text-foreground font-medium'
                : 'text-muted-foreground hover:text-foreground'
                }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="flex-1 overflow-auto scrollbar-none p-4">
          {tab === 'general' && <GeneralSettings />}
          {tab === 'keybindings' && <KeybindingsSettings />}
          {tab === 'about' && <AboutSettings />}
        </div>
      </DialogContent>
    </Dialog>
  )
}

const pctLabels: Record<string, string> = {
  '0': '0%', '25': '25%', '50': '50%', '75': '75%', '100': '100%',
}
const borderSizeLabels: Record<string, string> = { '0': 'None', '1': 'Thin', '2': 'Normal', '3': 'Thick' }

function ColorPickerField({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  return (
    <ColorPicker
      value={value}
      onValueChange={onChange}
      defaultFormat="hex"
    >
      <div className="flex items-center gap-3">
        <ColorPickerTrigger asChild>
          <Button
            variant="outline"
            className="flex items-center gap-2 px-3"
          >
            <ColorPickerSwatch className="size-4" />
            {value}
          </Button>
        </ColorPickerTrigger>
      </div>
      <ColorPickerContent>
        <ColorPickerArea />
        <div className="flex items-center gap-2">
          <ColorPickerEyeDropper />
          <div className="flex flex-1 flex-col gap-2">
            <ColorPickerHueSlider />
            <ColorPickerAlphaSlider />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ColorPickerFormatSelect />
          <ColorPickerInput />
        </div>
      </ColorPickerContent>
    </ColorPicker>
  )
}

function GeneralSettings() {
  const { theme, setTheme } = useTheme()
  const borderSize = useTilingStore(s => s.borderSize)
  const backgroundTransparency = useTilingStore(s => s.backgroundTransparency)
  const noiseAmount = useTilingStore(s => s.noiseAmount)
  const activePaneOpacity = useTilingStore(s => s.activePaneOpacity)
  const inactivePaneOpacity = useTilingStore(s => s.inactivePaneOpacity)
  const activeBorderColor = useTilingStore(s => s.activeBorderColor)
  const inactiveBorderColor = useTilingStore(s => s.inactiveBorderColor)
  const backgroundColor = useTilingStore(s => s.backgroundColor)
  const paneBackgroundColor = useTilingStore(s => s.paneBackgroundColor)

  const terminalActiveTheme = useTerminalSettings(s => s.activeTheme)

  return (
    <div className="space-y-2">
      <div>
        <h1 className='text-muted-foreground p-3 text-[11px]'>GENERAL</h1>
        <div className='bg-card border border-border p-2 rounded-xl'>
          <div className='flex p-2 justify-between items-center'>
            <div className=''>
              <h2 className="text-xs font-semibold">Theme</h2>
              <span className="text-xs text-muted-foreground">
                Choose how the app looks across the app.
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
              <h2 className="text-xs font-semibold">Background Color</h2>
              <span className="text-xs text-muted-foreground">
                Custom app background color override
              </span>
            </div>
            <ColorPickerField value={backgroundColor} onChange={v => useTilingStore.getState().setBackgroundColor(v)} />
          </div>
          <Separator className='my-2' />
          <div className='flex p-2 justify-between items-center'>
            <div className=''>
              <h2 className="text-xs font-semibold">Pane Background Color</h2>
              <span className="text-xs text-muted-foreground">
                Custom pane background color override
              </span>
            </div>
            <ColorPickerField value={paneBackgroundColor} onChange={v => useTilingStore.getState().setPaneBackgroundColor(v)} />
          </div>
        </div>
      </div>
      <div>
        <h1 className="text-muted-foreground p-3 text-[11px]">TERMINAL COLORS</h1>
        <div className="bg-card border border-border p-2 rounded-xl space-y-3">
          <div className='flex p-2 justify-between items-center'>
            <div>
              <h2 className="text-xs font-semibold">Color Theme</h2>
              <span className="text-xs text-muted-foreground">Terminal color scheme</span>
            </div>
            <Select value={terminalActiveTheme} onValueChange={(v) => useTerminalSettings.getState().setActiveTheme(v as string)}>
              <SelectTrigger className="w-45">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {terminalThemeNames.map(name => (
                    <SelectItem value={name} key={name}>{name}</SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>
      <div>
        <h1 className="text-muted-foreground p-3 text-[11px]">LAYOUT</h1>
        <div className="bg-card border border-border p-2 rounded-xl space-y-3">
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
            <ColorPickerField value={activeBorderColor} onChange={v => useTilingStore.getState().setActiveBorderColor(v)} />
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Inactive Border Color</h2>
              <span className="text-xs text-muted-foreground">Border color of unfocused panes</span>
            </div>
            <ColorPickerField value={inactiveBorderColor} onChange={v => useTilingStore.getState().setInactiveBorderColor(v)} />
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

interface KeybindingGroup {
  label: string
  bindings: { keys: string[]; description: string }[]
}

function KeybindingRow({ binding }: { binding: { keys: string[]; description: string } }) {
  return (
    <div className="flex items-center justify-between py-1.5">
      <span className="text-xs text-foreground">{binding.description}</span>
      <KbdGroup>
        {binding.keys.map((key, i) => (
          <Kbd key={i}>{key}</Kbd>
        ))}
      </KbdGroup>
    </div>
  )
}

function KeybindingGroupSection({ group }: { group: KeybindingGroup }) {
  return (
    <div>
      <h3 className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider mb-1.5">{group.label}</h3>
      <div className="bg-card border border-border rounded-xl divide-y divide-border">
        {group.bindings.map((binding, i) => (
          <div key={i} className="px-3">
            <KeybindingRow binding={binding} />
          </div>
        ))}
      </div>
    </div>
  )
}

function KeybindingsSettings() {
  const groups = getKeybindingGroups()

  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold mb-4">Keybindings</h2>
      {groups.map((group, i) => (
        <KeybindingGroupSection key={i} group={group} />
      ))}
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
