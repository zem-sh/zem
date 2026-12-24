import { useState } from 'react'
import { InlineSlider } from '@/components/motion/range-slider-inline'
import { useSettingsStore } from '@/store/settings-store'
import { ColorPickerField, DialogSection, DialogRow, DialogSeparator, borderSizeLabels } from '../shared'
import { useThemeStore } from '@/store/theme-store'
import { RotateCcwIcon } from '@hugeicons/core-free-icons'
import { Button, Icon, Input, Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue, Switch } from '@zem-sh/ui'

function getCssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

const DEFAULT_WIDTH_PRESETS = [0.33, 0.5, 0.66]
const DEFAULT_FLOATING_WIDTH = 0.46
const DEFAULT_FLOATING_HEIGHT = 0.52

/** Parse "0.33, 0.5, 0.66" into widths; null when nothing usable was entered. */
function parseWidthPresets(text: string): number[] | null {
  const values = text
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number)
    .filter(Number.isFinite)
    .map(v => Math.max(0.05, Math.min(1, v)))
  return values.length > 0 ? values : null
}

export function PaneSettings() {
  const overrides = useThemeStore(s => s.overrides)
  const borderSize = useSettingsStore(s => s.borderSize)
  const paneBackgroundColor = useSettingsStore(s => s.paneBackgroundColor)
  const activePaneOpacity = useSettingsStore(s => s.activePaneOpacity)
  const inactivePaneOpacity = useSettingsStore(s => s.inactivePaneOpacity)
  const defaultPaneWidth = useSettingsStore(s => s.defaultPaneWidth)
  const minPaneWidth = useSettingsStore(s => s.minPaneWidth)
  const widthPresets = useSettingsStore(s => s.widthPresets)
  const singlePaneFullWidth = useSettingsStore(s => s.singlePaneFullWidth)
  const showPaneHeaders = useSettingsStore(s => s.showPaneHeaders)
  const layoutAnimations = useSettingsStore(s => s.layoutAnimations)
  const floatingDefaultWidth = useSettingsStore(s => s.floatingDefaultWidth)
  const floatingDefaultHeight = useSettingsStore(s => s.floatingDefaultHeight)
  const activeBorderColor = useSettingsStore(s => s.activeBorderColor)
  const inactiveBorderColor = useSettingsStore(s => s.inactiveBorderColor)

  // The field is free text while typing, so the stored presets are the source
  // of truth only until the user edits it.
  const [presetsText, setPresetsText] = useState<string | null>(null)
  const presetsValue = presetsText ?? widthPresets.join(', ')
  const presetsInvalid = parseWidthPresets(presetsValue) === null

  const resetPaneSettings = () => {
    const settings = useSettingsStore.getState()
    settings.setShowPaneHeaders(true)
    settings.setLayoutAnimations(true)
    settings.setBorderSize(1)
    settings.setDefaultPaneWidth(0.5)
    settings.setMinPaneWidth(0.2)
    settings.setWidthPresets(DEFAULT_WIDTH_PRESETS)
    settings.setSinglePaneFullWidth(false)
    settings.setActivePaneOpacity(100)
    settings.setInactivePaneOpacity(60)
    settings.setFloatingDefaultWidth(DEFAULT_FLOATING_WIDTH)
    settings.setFloatingDefaultHeight(DEFAULT_FLOATING_HEIGHT)
    settings.setActiveBorderColor('')
    settings.setInactiveBorderColor('')
    settings.setPaneBackgroundColor('')
    useThemeStore.getState().resetOverride('--pane')
  }

  const paneSettingsChanged =
    !showPaneHeaders || !layoutAnimations || borderSize !== 1 || defaultPaneWidth !== 0.5 ||
    minPaneWidth !== 0.2 || widthPresets.join(',') !== DEFAULT_WIDTH_PRESETS.join(',') ||
    singlePaneFullWidth ||
    activePaneOpacity !== 100 || inactivePaneOpacity !== 60 ||
    floatingDefaultWidth !== DEFAULT_FLOATING_WIDTH || floatingDefaultHeight !== DEFAULT_FLOATING_HEIGHT ||
    activeBorderColor !== '' ||
    inactiveBorderColor !== '' || paneBackgroundColor !== '' || overrides['--pane'] !== undefined

  return (
    <>
      <DialogSection
        title="PANE"
        firstSection
        actions={paneSettingsChanged ? (
          <Button
            variant="ghost"
            onClick={resetPaneSettings}
            className="gap-1.5"
          >
            <Icon icon={RotateCcwIcon} size="md" /> Reset to default
          </Button>
        ) : undefined}
      >
        <DialogRow label="Border Size" itemId="settings-layout-border-size" description="Pane border width">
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
        <DialogRow label="Active Border Color" itemId="settings-layout-active-border-color" description="Border color of focused pane">
          <ColorPickerField
            value={activeBorderColor || getCssVar('--border')}
            onChange={v => useSettingsStore.getState().setActiveBorderColor(v)}
            themeVar="--border"
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Inactive Border Color" itemId="settings-layout-inactive-border-color" description="Border color of unfocused panes">
          <ColorPickerField
            value={inactiveBorderColor || getCssVar('--border')}
            onChange={v => useSettingsStore.getState().setInactiveBorderColor(v)}
            themeVar="--border"
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Pane Background Override" itemId="settings-layout-pane-background-override" description="Override the theme's pane color for every pane">
          <ColorPickerField
            value={overrides['--pane'] ?? ''}
            onChange={v => useThemeStore.getState().setOverride('--pane', v)}
            themeVar="--pane"
          />
        </DialogRow>
      </DialogSection>

      <DialogSection title="TILING">
        <DialogRow label="Layout Animations" itemId="settings-layout-animations" description="Animate pane resize, split, and move transitions">
          <Switch
            checked={layoutAnimations}
            onCheckedChange={v => useSettingsStore.getState().setLayoutAnimations(v)}
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Default Pane Width" itemId="settings-layout-default-pane-width" description="Width for new panes (0.1 – 1.0)">
          <div className="w-45">
            <InlineSlider
              aria-label="Default Pane Width"
              value={Math.round(defaultPaneWidth * 100)}
              onValueChange={(v) => useSettingsStore.getState().setDefaultPaneWidth(v / 100)}
              min={10}
              max={100}
              step={5}
              format={(v) => `${v}%`}
            />
          </div>
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Minimum Pane Width" itemId="settings-layout-min-pane-width" description="Narrowest a pane can be resized to (drag handle and width keys)">
          <div className="w-45">
            <InlineSlider
              aria-label="Minimum Pane Width"
              value={Math.round(minPaneWidth * 100)}
              onValueChange={(v) => useSettingsStore.getState().setMinPaneWidth(v / 100)}
              min={5}
              max={50}
              step={5}
              format={(v) => `${v}%`}
            />
          </div>
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Rotate Width Presets" itemId="settings-layout-rotate-width-presets" description="Column widths the rotate-width binding cycles through (comma separated, 0.05 – 1.0)">
          <div className="w-45">
            <Input
              value={presetsValue}
              aria-invalid={presetsInvalid}
              onChange={(e) => setPresetsText(e.target.value)}
              onBlur={() => {
                const parsed = parseWidthPresets(presetsValue)
                if (parsed) useSettingsStore.getState().setWidthPresets(parsed)
                if (parsed) setPresetsText(null)
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                const parsed = parseWidthPresets(presetsValue)
                if (parsed) {
                  useSettingsStore.getState().setWidthPresets(parsed)
                  setPresetsText(null)
                }
              }}
            />
            {presetsInvalid && (
              <p className="mt-1 text-xs text-destructive">Enter at least one width, e.g. 0.33, 0.5, 0.66</p>
            )}
          </div>
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Single Pane Full Width" itemId="settings-layout-single-pane-full-width" description="Stretch a tab's only pane over the full width; adding a pane restores the column widths">
          <Switch
            checked={singlePaneFullWidth}
            onCheckedChange={v => useSettingsStore.getState().setSinglePaneFullWidth(v)}
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Show Pane Headers" itemId="settings-layout-show-pane-headers" description="Display header bar on each pane">
          <Switch
            checked={showPaneHeaders}
            onCheckedChange={v => useSettingsStore.getState().setShowPaneHeaders(v)}
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Active Pane Opacity" itemId="settings-layout-active-pane-opacity" description="Opacity of the focused pane">
          <div className="w-45">
            <InlineSlider
              aria-label="Active Pane Opacity"
              format={(v) => `${v}%`}
              value={activePaneOpacity}
              onValueChange={(v) => useSettingsStore.getState().setActivePaneOpacity(v)}
              min={0}
              max={100}
              step={10}
            />
          </div>
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Inactive Pane Opacity" itemId="settings-layout-inactive-pane-opacity" description="Opacity of unfocused panes">
          <div className="w-45">
            <InlineSlider
              aria-label="Inactive Pane Opacity"
              format={(v) => `${v}%`}
              value={inactivePaneOpacity}
              onValueChange={(v) => useSettingsStore.getState().setInactivePaneOpacity(v)}
              min={0}
              max={100}
              step={10}
            />
          </div>
        </DialogRow>
      </DialogSection>

      <DialogSection title="FLOATING">
        <DialogRow label="Default Window Width" itemId="settings-layout-floating-default-width" description="Width for new floating windows (0.1 – 1.0)">
          <div className="w-45">
            <InlineSlider
              aria-label="Default Window Width"
              value={Math.round(floatingDefaultWidth * 100)}
              onValueChange={(v) => useSettingsStore.getState().setFloatingDefaultWidth(v / 100)}
              min={10}
              max={100}
              step={5}
              format={(v) => `${v}%`}
            />
          </div>
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Default Window Height" itemId="settings-layout-floating-default-height" description="Height for new floating windows (0.1 – 1.0)">
          <div className="w-45">
            <InlineSlider
              aria-label="Default Window Height"
              value={Math.round(floatingDefaultHeight * 100)}
              onValueChange={(v) => useSettingsStore.getState().setFloatingDefaultHeight(v / 100)}
              min={10}
              max={100}
              step={5}
              format={(v) => `${v}%`}
            />
          </div>
        </DialogRow>
      </DialogSection>
    </>
  )
}
