import { useTheme } from '@/components/theme-provider'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { RangeSlider } from '@/components/motion/range-slider'
import { useSettingsStore } from '@/store/settings-store'
import { Switch } from '@/components/ui/switch'
import { SettingsSection, SettingsItem, SettingsSeparator, ColorPickerField, borderSizeLabels } from './shared'

export function GeneralSettings() {
  const { theme, setTheme } = useTheme()
  const borderSize = useSettingsStore(s => s.borderSize)
  const backgroundTransparency = useSettingsStore(s => s.backgroundTransparency)
  const backgroundColor = useSettingsStore(s => s.backgroundColor)
  const noiseAmount = useSettingsStore(s => s.noiseAmount)
  const activePaneOpacity = useSettingsStore(s => s.activePaneOpacity)
  const inactivePaneOpacity = useSettingsStore(s => s.inactivePaneOpacity)
  const activeBorderColor = useSettingsStore(s => s.activeBorderColor)
  const inactiveBorderColor = useSettingsStore(s => s.inactiveBorderColor)
  const paneBackgroundColor = useSettingsStore(s => s.paneBackgroundColor)
  const layoutBackground = useSettingsStore(s => s.layoutBackground)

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
        <SettingsItem label="Layout Background" description="Main content area background color">
          <ColorPickerField value={layoutBackground} onChange={v => useSettingsStore.getState().setLayoutBackground(v)} themeVar="--playground" />
        </SettingsItem>
      </SettingsSection>
      <SettingsSection title="BACKGROUND">
        <SettingsItem label="Background Color" description="Custom background color override">
          <ColorPickerField value={backgroundColor} onChange={v => useSettingsStore.getState().setBackgroundColor(v)} themeVar="--background" />
        </SettingsItem>
        <SettingsSeparator />
        <SettingsItem label="Background Transparency" description="Background opacity">
          <div className="flex items-center gap-3 w-45">
            <RangeSlider
              value={backgroundTransparency}
              onValueChange={(v) => useSettingsStore.getState().setBackgroundTransparency(v)}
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
              onValueChange={(v) => useSettingsStore.getState().setNoiseAmount(v)}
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
            checked={useSettingsStore.getState().showPaneHeaders}
            onCheckedChange={v => useSettingsStore.getState().setShowPaneHeaders(v)}
          />
        </SettingsItem>
        <SettingsSeparator />
        <SettingsItem label="Pane Background Color" description="Custom pane background color override">
          <ColorPickerField value={paneBackgroundColor} onChange={v => useSettingsStore.getState().setPaneBackgroundColor(v)} themeVar="--pane" />
        </SettingsItem>
        <SettingsSeparator />
        <SettingsItem label="Border Size" description="Pane border width">
          <Select value={String(borderSize)} onValueChange={v => useSettingsStore.getState().setBorderSize(Number(v))}>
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
          <ColorPickerField value={activeBorderColor} onChange={v => useSettingsStore.getState().setActiveBorderColor(v)} themeVar="--border" />
        </SettingsItem>
        <SettingsSeparator />
        <SettingsItem label="Inactive Border Color" description="Border color of unfocused panes">
          <ColorPickerField value={inactiveBorderColor} onChange={v => useSettingsStore.getState().setInactiveBorderColor(v)} themeVar="--border" />
        </SettingsItem>
        <SettingsSeparator />
        <SettingsItem label="Active Pane Opacity" description="Opacity of the focused pane">
          <div className="flex items-center gap-3 w-45">
            <RangeSlider
              value={activePaneOpacity}
              onValueChange={(v) => useSettingsStore.getState().setActivePaneOpacity(v)}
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
              onValueChange={(v) => useSettingsStore.getState().setInactivePaneOpacity(v)}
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
