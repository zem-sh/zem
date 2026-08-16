import { useTheme } from '@/components/theme-provider'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { RangeSlider } from '@/components/motion/range-slider'
import { useSettingsStore } from '@/store/settings-store'
import { Switch } from '@/components/ui/switch'
import { DialogSection, DialogRow, DialogSeparator, ColorPickerField, borderSizeLabels } from '../shared'
import { useThemeVariantStore } from '@/store/theme-store'
import { themeVariants } from '@/lib/theme'

function getCssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

function setCssVar(name: string, value: string) {
  document.documentElement.style.setProperty(name, value)
}

function saveCustomColor(varName: string, value: string) {
  useThemeVariantStore.getState().setCustomColor(varName, value)
}

export function GeneralSettings() {
  const { theme, setTheme } = useTheme()
  const variant = useThemeVariantStore(s => s.variant)
  const setVariant = useThemeVariantStore(s => s.setVariant)
  const borderSize = useSettingsStore(s => s.borderSize)
  const backgroundTransparency = useSettingsStore(s => s.backgroundTransparency)
  const noiseAmount = useSettingsStore(s => s.noiseAmount)
  const activePaneOpacity = useSettingsStore(s => s.activePaneOpacity)
  const inactivePaneOpacity = useSettingsStore(s => s.inactivePaneOpacity)
  const leaderHintMode = useSettingsStore(s => s.leaderHintMode)
  const defaultPaneWidth = useSettingsStore(s => s.defaultPaneWidth)
  const showPaneHeaders = useSettingsStore(s => s.showPaneHeaders)
  const layoutAnimations = useSettingsStore(s => s.layoutAnimations)

  const handleColorChange = (cssVar: string) => (v: string) => {
    setCssVar(cssVar, v)
    saveCustomColor(cssVar, v)
  }

  return (
    <div className="space-y-2">
      <DialogSection title="GENERAL">
        <DialogRow label="Theme Variant" description="Color scheme preset">
          <Select value={variant} onValueChange={setVariant}>
            <SelectTrigger className="w-45">
              <SelectValue placeholder="Theme Variant" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {themeVariants.map(v => (
                  <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Mode" description="Dark or light appearance">
          <Select value={theme} onValueChange={(value) => setTheme(value as any)}>
            <SelectTrigger className="w-45">
              <SelectValue placeholder="Mode" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="light">Light</SelectItem>
                <SelectItem value="dark">Dark</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Layout Background" description="Main content area background color">
          <ColorPickerField value={getCssVar('--secondary')} onChange={handleColorChange('--secondary')} themeVar="--secondary" />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Leader Hints" description="How keybinding sequences are shown after the leader key">
          <Select value={leaderHintMode} onValueChange={(value) => useSettingsStore.getState().setLeaderHintMode(value as typeof leaderHintMode)}>
            <SelectTrigger className="w-45">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="disabled">Disabled</SelectItem>
                <SelectItem value="compact">Compact</SelectItem>
                <SelectItem value="full">Full</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </DialogRow>
      </DialogSection>
      <DialogSection title="BACKGROUND">
        <DialogRow label="Background Color" description="Custom background color override">
          <ColorPickerField value={getCssVar('--background')} onChange={handleColorChange('--background')} themeVar="--background" />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Background Transparency" description="Background opacity">
          <div className="flex items-center gap-3 w-45">
            <RangeSlider
              value={backgroundTransparency}
              onValueChange={(v) => useSettingsStore.getState().setBackgroundTransparency(v)}
              min={0}
              max={100}
              step={10}
            />
          </div>
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Noise Amount" description="Grain texture overlay intensity">
          <div className="flex items-center gap-3 w-45">
            <RangeSlider
              value={noiseAmount}
              onValueChange={(v) => useSettingsStore.getState().setNoiseAmount(v)}
              min={0}
              max={30}
              step={5}
            />
          </div>
        </DialogRow>
      </DialogSection>

      <DialogSection title="PANE">
        <DialogRow label="Show Pane Headers" description="Display header bar on each pane">
          <Switch
            checked={showPaneHeaders}
            onCheckedChange={v => useSettingsStore.getState().setShowPaneHeaders(v)}
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Layout Animations" description="Animate pane resize, split, and move transitions">
          <Switch
            checked={layoutAnimations}
            onCheckedChange={v => useSettingsStore.getState().setLayoutAnimations(v)}
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Pane Background Color" description="Custom pane background color override">
          <ColorPickerField value={getCssVar('--pane')} onChange={handleColorChange('--pane')} themeVar="--pane" />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Border Size" description="Pane border width">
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
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Default Pane Width" description="Width for new panes (0.1 – 1.0)">
          <div className="flex items-center gap-3 w-45">
            <RangeSlider
              value={Math.round(defaultPaneWidth * 100)}
              onValueChange={(v) => useSettingsStore.getState().setDefaultPaneWidth(v / 100)}
              min={10}
              max={100}
              step={5}
            />
          </div>
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Active Border Color" description="Border color of focused pane">
          <ColorPickerField value={getCssVar('--border')} onChange={handleColorChange('--border')} themeVar="--border" />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Inactive Border Color" description="Border color of unfocused panes">
          <ColorPickerField value={getCssVar('--border')} onChange={handleColorChange('--border')} themeVar="--border" />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Active Pane Opacity" description="Opacity of the focused pane">
          <div className="flex items-center gap-3 w-45">
            <RangeSlider
              value={activePaneOpacity}
              onValueChange={(v) => useSettingsStore.getState().setActivePaneOpacity(v)}
              min={0}
              max={100}
              step={10}
            />
          </div>
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Inactive Pane Opacity" description="Opacity of unfocused panes">
          <div className="flex items-center gap-3 w-45">
            <RangeSlider
              value={inactivePaneOpacity}
              onValueChange={(v) => useSettingsStore.getState().setInactivePaneOpacity(v)}
              min={0}
              max={100}
              step={10}
            />
          </div>
        </DialogRow>
      </DialogSection>

    </div>
  )
}
