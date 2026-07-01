import { useTheme } from '@/components/theme-provider'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { RangeSlider } from '@/components/motion/range-slider'
import { useLayoutStore } from '@/store/layout-store'
import { useAppearanceStore } from '@/store/appearance-store'
import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { SettingsSection, SettingsItem, SettingsSeparator, ColorPickerField, borderSizeLabels } from './shared'
import { open } from '@tauri-apps/plugin-dialog'

export function GeneralSettings() {
  const { theme, setTheme } = useTheme()
  const borderSize = useLayoutStore(s => s.borderSize)
  const sidebarBackgroundTransparency = useAppearanceStore(s => s.sidebarBackgroundTransparency)
  const sidebarBackgroundColor = useAppearanceStore(s => s.sidebarBackgroundColor)
  const noiseAmount = useAppearanceStore(s => s.noiseAmount)
  const activePaneOpacity = useAppearanceStore(s => s.activePaneOpacity)
  const inactivePaneOpacity = useAppearanceStore(s => s.inactivePaneOpacity)
  const activeBorderColor = useAppearanceStore(s => s.activeBorderColor)
  const inactiveBorderColor = useAppearanceStore(s => s.inactiveBorderColor)
  const paneBackgroundColor = useAppearanceStore(s => s.paneBackgroundColor)
  const backgroundType = useAppearanceStore(s => s.backgroundType)
  const background = useAppearanceStore(s => s.background)

  return (
    <div className="space-y-2">
      <SettingsSection title="GENERAL">
        <SettingsItem label="Theme" description="Choose how the app looks across the app.">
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
        </SettingsItem>
        <SettingsSeparator />
        <SettingsItem label="Background Type" description="Main content area background">
          <Select value={backgroundType} onValueChange={(v) => useAppearanceStore.getState().setBackgroundType(v as any)}>
            <SelectTrigger className="w-45">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="solid">Solid Color</SelectItem>
                <SelectItem value="gradient">Gradient</SelectItem>
                <SelectItem value="image">Image</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </SettingsItem>
        {backgroundType === 'solid' && (
          <SettingsItem label="Background Color" description="Solid background color">
            <ColorPickerField value={background} onChange={v => useAppearanceStore.getState().setBackground(v)} />
          </SettingsItem>
        )}
        {backgroundType === 'gradient' && (
          <SettingsItem label="Background Gradient" description="CSS gradient value">
            <Input
              value={background}
              onChange={e => useAppearanceStore.getState().setBackground(e.target.value)}
              placeholder="linear-gradient(45deg, #000, #fff)"
              className="w-45 font-mono text-xs"
            />
          </SettingsItem>
        )}
        {backgroundType === 'image' && (
          <SettingsItem label="Background Image" description="Image file path">
            <div className="flex items-center gap-2 w-45">
              <Input
                value={background}
                onChange={e => useAppearanceStore.getState().setBackground(e.target.value)}
                placeholder="/path/to/image.jpg"
                className="flex-1 font-mono text-xs"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  try {
                    const file = await open({
                      multiple: false,
                      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'] }]
                    })
                    if (file) {
                      useAppearanceStore.getState().setBackground(file)
                    }
                  } catch (e) {
                    console.error('File dialog failed:', e)
                  }
                }}
              >
                Browse
              </Button>
            </div>
          </SettingsItem>
        )}
      </SettingsSection>
      <SettingsSection title="SIDEBAR">
        <SettingsItem label="Sidebar Background Color" description="Custom sidebar background color override">
          <ColorPickerField value={sidebarBackgroundColor} onChange={v => useAppearanceStore.getState().setSidebarBackgroundColor(v)} />
        </SettingsItem>
        <SettingsSeparator />
        <SettingsItem label="Background Transparency" description="Sidebar background opacity">
          <div className="flex items-center gap-3 w-45">
            <RangeSlider
              value={sidebarBackgroundTransparency}
              onValueChange={(v) => useAppearanceStore.getState().setSidebarBackgroundTransparency(v)}
              min={0}
              max={100}
              step={10}
            />
          </div>
        </SettingsItem>
        <SettingsSeparator />
        <SettingsItem label="Noise Amount" description="Grain texture overlay intensity">
          <div className="flex items-center gap-3 w-45">
            <RangeSlider
              value={noiseAmount}
              onValueChange={(v) => useAppearanceStore.getState().setNoiseAmount(v)}
              min={0}
              max={30}
              step={5}
            />
          </div>
        </SettingsItem>
      </SettingsSection>

      <SettingsSection title="PANE">
        <SettingsItem label="Show Pane Headers" description="Display header bar on each pane">
          <Switch
            checked={useLayoutStore.getState().showPaneHeaders}
            onCheckedChange={v => useLayoutStore.getState().setShowPaneHeaders(v)}
          />
        </SettingsItem>
        <SettingsSeparator />
        <SettingsItem label="Pane Background Color" description="Custom pane background color override">
          <ColorPickerField value={paneBackgroundColor} onChange={v => useAppearanceStore.getState().setPaneBackgroundColor(v)} />
        </SettingsItem>
        <SettingsSeparator />
        <SettingsItem label="Border Size" description="Pane border width">
          <Select value={String(borderSize)} onValueChange={v => useLayoutStore.getState().setBorderSize(Number(v))}>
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
        </SettingsItem>
        <SettingsSeparator />
        <SettingsItem label="Active Border Color" description="Border color of focused pane">
          <ColorPickerField value={activeBorderColor} onChange={v => useAppearanceStore.getState().setActiveBorderColor(v)} />
        </SettingsItem>
        <SettingsSeparator />
        <SettingsItem label="Inactive Border Color" description="Border color of unfocused panes">
          <ColorPickerField value={inactiveBorderColor} onChange={v => useAppearanceStore.getState().setInactiveBorderColor(v)} />
        </SettingsItem>
        <SettingsSeparator />
        <SettingsItem label="Active Pane Opacity" description="Opacity of the focused pane">
          <div className="flex items-center gap-3 w-45">
            <RangeSlider
              value={activePaneOpacity}
              onValueChange={(v) => useAppearanceStore.getState().setActivePaneOpacity(v)}
              min={0}
              max={100}
              step={10}
            />
          </div>
        </SettingsItem>
        <SettingsSeparator />
        <SettingsItem label="Inactive Pane Opacity" description="Opacity of unfocused panes">
          <div className="flex items-center gap-3 w-45">
            <RangeSlider
              value={inactivePaneOpacity}
              onValueChange={(v) => useAppearanceStore.getState().setInactivePaneOpacity(v)}
              min={0}
              max={100}
              step={10}
            />
          </div>
        </SettingsItem>
      </SettingsSection>

    </div>
  )
}
