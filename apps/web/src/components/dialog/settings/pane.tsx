import { RangeSlider } from '@/components/motion/range-slider'
import { useSettingsStore } from '@/store/settings-store'
import { ColorPickerField, DialogSection, DialogRow, DialogSeparator, borderSizeLabels } from '../shared'
import { useThemeStore } from '@/store/theme-store'
import { RotateCcwIcon } from '@hugeicons/core-free-icons'
import { Button, Icon, Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue, Switch } from '@zem-sh/ui'

function getCssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

export function PaneSettings() {
  const overrides = useThemeStore(s => s.overrides)
  const borderSize = useSettingsStore(s => s.borderSize)
  const paneBackgroundColor = useSettingsStore(s => s.paneBackgroundColor)
  const activePaneOpacity = useSettingsStore(s => s.activePaneOpacity)
  const inactivePaneOpacity = useSettingsStore(s => s.inactivePaneOpacity)
  const defaultPaneWidth = useSettingsStore(s => s.defaultPaneWidth)
  const showPaneHeaders = useSettingsStore(s => s.showPaneHeaders)
  const layoutAnimations = useSettingsStore(s => s.layoutAnimations)
  const activeBorderColor = useSettingsStore(s => s.activeBorderColor)
  const inactiveBorderColor = useSettingsStore(s => s.inactiveBorderColor)

  const resetPaneSettings = () => {
    const settings = useSettingsStore.getState()
    settings.setShowPaneHeaders(true)
    settings.setLayoutAnimations(true)
    settings.setBorderSize(1)
    settings.setDefaultPaneWidth(0.5)
    settings.setActivePaneOpacity(100)
    settings.setInactivePaneOpacity(60)
    settings.setActiveBorderColor('')
    settings.setInactiveBorderColor('')
    settings.setPaneBackgroundColor('')
    useThemeStore.getState().resetOverride('--pane')
  }

  const paneSettingsChanged =
    !showPaneHeaders || !layoutAnimations || borderSize !== 1 || defaultPaneWidth !== 0.5 ||
    activePaneOpacity !== 100 || inactivePaneOpacity !== 60 || activeBorderColor !== '' ||
    inactiveBorderColor !== '' || paneBackgroundColor !== '' || overrides['--pane'] !== undefined

  return (
    <div className="space-y-2">
      <DialogSection
        title="PANE"
        actions={paneSettingsChanged ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={resetPaneSettings}
            className="h-7 gap-1.5 px-2 text-[11px]"
          >
            <Icon icon={RotateCcwIcon} size="md" /> Reset to default
          </Button>
        ) : undefined}
      >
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
              showValue
              value={Math.round(defaultPaneWidth * 100)}
              onValueChange={(v) => useSettingsStore.getState().setDefaultPaneWidth(v / 100)}
              min={10}
              max={100}
              step={5}
              formatValue={(v) => `${v}%`}
            />
          </div>
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Active Border Color" description="Border color of focused pane">
          <ColorPickerField
            value={activeBorderColor || getCssVar('--border')}
            onChange={v => useSettingsStore.getState().setActiveBorderColor(v)}
            themeVar="--border"
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Inactive Border Color" description="Border color of unfocused panes">
          <ColorPickerField
            value={inactiveBorderColor || getCssVar('--border')}
            onChange={v => useSettingsStore.getState().setInactiveBorderColor(v)}
            themeVar="--border"
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Pane Background Override" description="Override the theme's pane color for every pane">
          <ColorPickerField
            value={overrides['--pane'] ?? ''}
            onChange={v => useThemeStore.getState().setOverride('--pane', v)}
            themeVar="--pane"
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Active Pane Opacity" description="Opacity of the focused pane">
          <div className="flex items-center gap-3 w-45">
            <RangeSlider
              showValue
              formatValue={(v) => `${v}%`}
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
              showValue
              formatValue={(v) => `${v}%`}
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
