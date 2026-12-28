import { useState } from 'react'
import { InlineSlider } from '@/components/motion/range-slider-inline'
import { useSettingsStore } from '@/store/settings-store'
import { ColorPickerField, DialogSection, DialogRow, DialogSeparator, borderSizeLabels } from '../shared'
import { SpacingEditor } from './spacing-editor'
import {
  DEFAULT_LAYOUT_ANIMATION_DAMPING_RATIO,
  DEFAULT_LAYOUT_ANIMATION_STIFFNESS,
  MAX_LAYOUT_ANIMATION_DAMPING_RATIO,
  MAX_LAYOUT_ANIMATION_STIFFNESS,
  MIN_LAYOUT_ANIMATION_DAMPING_RATIO,
  MIN_LAYOUT_ANIMATION_STIFFNESS,
} from '@/lib/layout-motion'
import { RotateCcwIcon } from '@hugeicons/core-free-icons'
import { Button, Icon, Input, Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue, Switch } from '@zem-sh/ui'

const DEFAULT_WIDTH_PRESETS = [0.33, 0.5, 0.66, 0.8]
const DEFAULT_HEIGHT_PRESETS = [0.33, 0.5, 0.66]
const DEFAULT_FLOATING_WIDTH = 0.46
const DEFAULT_FLOATING_HEIGHT = 0.52
const DEFAULT_GAPS = 8
const DEFAULT_OUTER_GAP = 10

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
  const borderSize = useSettingsStore(s => s.borderSize)
  const activePaneOpacity = useSettingsStore(s => s.activePaneOpacity)
  const inactivePaneOpacity = useSettingsStore(s => s.inactivePaneOpacity)
  const defaultPaneWidth = useSettingsStore(s => s.defaultPaneWidth)
  const minPaneWidth = useSettingsStore(s => s.minPaneWidth)
  const widthPresets = useSettingsStore(s => s.widthPresets)
  const heightPresets = useSettingsStore(s => s.heightPresets)
  const gaps = useSettingsStore(s => s.gaps)
  const outerTopGap = useSettingsStore(s => s.outerTopGap)
  const outerRightGap = useSettingsStore(s => s.outerRightGap)
  const outerBottomGap = useSettingsStore(s => s.outerBottomGap)
  const outerLeftGap = useSettingsStore(s => s.outerLeftGap)
  const centerFocusedColumn = useSettingsStore(s => s.centerFocusedColumn)
  const alwaysCenterSingleColumn = useSettingsStore(s => s.alwaysCenterSingleColumn)
  const defaultColumnDisplay = useSettingsStore(s => s.defaultColumnDisplay)
  const singlePaneFullWidth = useSettingsStore(s => s.singlePaneFullWidth)
  const showPaneHeaders = useSettingsStore(s => s.showPaneHeaders)
  const layoutAnimations = useSettingsStore(s => s.layoutAnimations)
  const layoutAnimationStiffness = useSettingsStore(s => s.layoutAnimationStiffness)
  const layoutAnimationDampingRatio = useSettingsStore(s => s.layoutAnimationDampingRatio)
  const floatingDefaultWidth = useSettingsStore(s => s.floatingDefaultWidth)
  const floatingDefaultHeight = useSettingsStore(s => s.floatingDefaultHeight)
  const activeBorderColor = useSettingsStore(s => s.activeBorderColor)

  // The field is free text while typing, so the stored presets are the source
  // of truth only until the user edits it.
  const [presetsText, setPresetsText] = useState<string | null>(null)
  const presetsValue = presetsText ?? widthPresets.join(', ')
  const presetsInvalid = parseWidthPresets(presetsValue) === null
  const [heightPresetsText, setHeightPresetsText] = useState<string | null>(null)
  const heightPresetsValue = heightPresetsText ?? heightPresets.join(', ')
  const heightPresetsInvalid = parseWidthPresets(heightPresetsValue) === null

  const resetPaneSettings = () => {
    const settings = useSettingsStore.getState()
    settings.setShowPaneHeaders(true)
    settings.setLayoutAnimations(true)
    settings.setLayoutAnimationStiffness(DEFAULT_LAYOUT_ANIMATION_STIFFNESS)
    settings.setLayoutAnimationDampingRatio(DEFAULT_LAYOUT_ANIMATION_DAMPING_RATIO)
    settings.setBorderSize(1)
    settings.setDefaultPaneWidth(0.5)
    settings.setMinPaneWidth(0.2)
    settings.setWidthPresets(DEFAULT_WIDTH_PRESETS)
    settings.setHeightPresets(DEFAULT_HEIGHT_PRESETS)
    settings.setGaps(DEFAULT_GAPS)
    settings.setOuterTopGap(DEFAULT_OUTER_GAP)
    settings.setOuterRightGap(DEFAULT_OUTER_GAP)
    settings.setOuterBottomGap(DEFAULT_OUTER_GAP)
    settings.setOuterLeftGap(DEFAULT_OUTER_GAP)
    settings.setCenterFocusedColumn('never')
    settings.setAlwaysCenterSingleColumn(false)
    settings.setDefaultColumnDisplay('normal')
    settings.setSinglePaneFullWidth(false)
    settings.setActivePaneOpacity(100)
    settings.setInactivePaneOpacity(60)
    settings.setFloatingDefaultWidth(DEFAULT_FLOATING_WIDTH)
    settings.setFloatingDefaultHeight(DEFAULT_FLOATING_HEIGHT)
    settings.setActiveBorderColor('')
  }

  const paneSettingsChanged =
    !showPaneHeaders || !layoutAnimations ||
    layoutAnimationStiffness !== DEFAULT_LAYOUT_ANIMATION_STIFFNESS ||
    layoutAnimationDampingRatio !== DEFAULT_LAYOUT_ANIMATION_DAMPING_RATIO ||
    borderSize !== 1 ||
    defaultPaneWidth !== 0.5 ||
    minPaneWidth !== 0.2 || widthPresets.join(',') !== DEFAULT_WIDTH_PRESETS.join(',') ||
    heightPresets.join(',') !== DEFAULT_HEIGHT_PRESETS.join(',') ||
    gaps !== DEFAULT_GAPS || outerTopGap !== DEFAULT_OUTER_GAP || outerRightGap !== DEFAULT_OUTER_GAP ||
    outerBottomGap !== DEFAULT_OUTER_GAP || outerLeftGap !== DEFAULT_OUTER_GAP ||
    centerFocusedColumn !== 'never' || alwaysCenterSingleColumn ||
    defaultColumnDisplay !== 'normal' ||
    singlePaneFullWidth ||
    activePaneOpacity !== 100 || inactivePaneOpacity !== 60 ||
    floatingDefaultWidth !== DEFAULT_FLOATING_WIDTH || floatingDefaultHeight !== DEFAULT_FLOATING_HEIGHT ||
    activeBorderColor !== ''

  return (
    <>
      <DialogSection
        title="TILING"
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
        <DialogRow label="Layout Animations" itemId="settings-layout-animations" description="Spring-animate pane moves, resizes, splits, and focused-column scrolling">
          <Switch
            checked={layoutAnimations}
            onCheckedChange={v => useSettingsStore.getState().setLayoutAnimations(v)}
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Animation Stiffness" itemId="settings-layout-animation-stiffness" description="Spring stiffness for layout motion; higher moves faster">
          <div className="w-45">
            <InlineSlider
              aria-label="Animation Stiffness"
              value={layoutAnimationStiffness}
              onValueChange={v => useSettingsStore.getState().setLayoutAnimationStiffness(v)}
              min={MIN_LAYOUT_ANIMATION_STIFFNESS}
              max={MAX_LAYOUT_ANIMATION_STIFFNESS}
              step={50}
              format={v => String(Math.round(v))}
            />
          </div>
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Animation Damping" itemId="settings-layout-animation-damping" description="1 never overshoots; lower values arrive sooner with a slight overshoot">
          <div className="w-45">
            <InlineSlider
              aria-label="Animation Damping"
              value={layoutAnimationDampingRatio}
              onValueChange={v => useSettingsStore.getState().setLayoutAnimationDampingRatio(v)}
              min={MIN_LAYOUT_ANIMATION_DAMPING_RATIO}
              max={MAX_LAYOUT_ANIMATION_DAMPING_RATIO}
              step={0.05}
              format={v => Number(v).toFixed(2)}
            />
          </div>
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
        <DialogRow label="Height Presets" itemId="settings-layout-height-presets" description="Pane heights the cycle-height binding rotates through (comma separated, 0.05 – 0.95)">
          <div className="w-45">
            <Input
              value={heightPresetsValue}
              aria-invalid={heightPresetsInvalid}
              onChange={(e) => setHeightPresetsText(e.target.value)}
              onBlur={() => {
                const parsed = parseWidthPresets(heightPresetsValue)
                if (parsed) useSettingsStore.getState().setHeightPresets(parsed.map(v => Math.min(0.95, v)))
                if (parsed) setHeightPresetsText(null)
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                const parsed = parseWidthPresets(heightPresetsValue)
                if (parsed) {
                  useSettingsStore.getState().setHeightPresets(parsed.map(v => Math.min(0.95, v)))
                  setHeightPresetsText(null)
                }
              }}
            />
            {heightPresetsInvalid && (
              <p className="mt-1 text-xs text-destructive">Enter at least one height, e.g. 0.33, 0.5, 0.66</p>
            )}
          </div>
        </DialogRow>
        <DialogSeparator />
        <SpacingEditor />
        <DialogSeparator />
        <DialogRow label="Border Size" itemId="settings-layout-border-size" description="Width of the ring around the focused pane">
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
        <DialogRow label="Active Border Color" itemId="settings-layout-active-border-color" description="Ring drawn outside the focused pane">
          <ColorPickerField
            value={activeBorderColor}
            onChange={v => useSettingsStore.getState().setActiveBorderColor(v)}
            themeVar="--ring"
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Focused Column" itemId="settings-layout-center-focused-column" description="Where the focused column lands when focus moves">
          <Select value={centerFocusedColumn} onValueChange={v => useSettingsStore.getState().setCenterFocusedColumn(v as 'never' | 'always' | 'on-overflow')}>
            <SelectTrigger className="w-45">
              <SelectValue>
                {centerFocusedColumn === 'always' ? 'Always center' : centerFocusedColumn === 'on-overflow' ? 'Center on overflow' : 'Reveal as needed'}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="never">Reveal as needed</SelectItem>
                <SelectItem value="always">Always center</SelectItem>
                <SelectItem value="on-overflow">Center on overflow</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Center Lone Column" itemId="settings-layout-center-lone-column" description="Center a tab's only column">
          <Switch
            checked={alwaysCenterSingleColumn}
            onCheckedChange={v => useSettingsStore.getState().setAlwaysCenterSingleColumn(v)}
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="New Columns" itemId="settings-layout-default-column-display" description="How a newly opened column shows its panes">
          <Select value={defaultColumnDisplay} onValueChange={v => useSettingsStore.getState().setDefaultColumnDisplay(v as 'normal' | 'tabbed')}>
            <SelectTrigger className="w-45">
              <SelectValue>{defaultColumnDisplay === 'tabbed' ? 'Show as tabs' : 'Stack panes'}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="normal">Stack panes</SelectItem>
                <SelectItem value="tabbed">Show as tabs</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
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
