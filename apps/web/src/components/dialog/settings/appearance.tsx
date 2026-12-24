import { useCallback, useEffect, useRef } from 'react'
import { CheckIcon, Download01Icon, MinusIcon, MonitorIcon, MoonIcon, PlusIcon, Sun03Icon, TrashIcon, Upload01Icon } from '@hugeicons/core-free-icons'
import { useToast } from '@/components/toast-provider'
import { useTheme } from '@/components/theme-provider'
import { useThemeStore, droppedCustomThemes, type ThemeModeSetting } from '@/store/theme-store'
import { useSettingsStore } from '@/store/settings-store'
import { InlineSlider } from '@/components/motion/range-slider-inline'
import { useDialogStore } from '@/store/dialog-store'
import { isTauri, openTextFiles } from '@/lib/platform'
import { ZOOM_MAX, ZOOM_MIN, ZOOM_STEP, useZoom, zoomBy } from '@/lib/zoom'
import { findThemes, parseThemeJson, themeChoices, themeForMode, themeToJson, type ThemeDefinition } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { DialogSection, DialogRow, DialogSeparator } from '../shared'
import { ThemePreview } from './theme-preview'
import { Button, Icon, Switch } from '@zem-sh/ui'

/** Blob download, the same mechanism the keymap export uses. */
function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

const MODES: { value: ThemeModeSetting; label: string; description: string; icon: typeof MonitorIcon }[] = [
  { value: 'system', label: 'System', description: 'Follows the OS setting', icon: MonitorIcon },
  { value: 'light', label: 'Light', description: 'Always light', icon: Sun03Icon },
  { value: 'dark', label: 'Dark', description: 'Always dark', icon: MoonIcon },
]

/** A card that paints a theme, used both for picking the mode and for picking a theme. */
function PreviewCard({
  label,
  selected,
  disabled,
  onSelect,
  badge,
  actions,
  hint,
  children,
}: {
  label: string
  selected: boolean
  disabled?: boolean
  onSelect: () => void
  badge?: React.ReactNode
  actions?: React.ReactNode
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div className={cn("flex min-w-0 flex-col bg-accent/30 rounded-lg transition-colors hover:bg-accent/50",

      selected && 'ring-1 ring-primary',
      disabled && 'cursor-not-allowed opacity-60 hover:bg-transparent',

    )}>
      <button
        type="button"
        onClick={onSelect}
        disabled={disabled}
        aria-pressed={selected}
        title={disabled ? hint : undefined}
        className={cn(
          'relative block w-full rounded-lg p-1 text-start transition-colors',
        )}
      >
        {children}
      </button>
      <div className="flex items-center gap-1 px-1 pb-1">
        <div className="min-w-0 flex-1  pl-1">
          <div className="flex items-center gap-1.5">
            {badge}
            <span className="truncate text-xs font-medium">{label}</span>
          </div>
          {hint && <span className="block truncate text-[10px] text-muted-foreground">{hint}</span>}
        </div>
        {actions && <div className="flex shrink-0 items-center">{actions}</div>}
      </div>
    </div>
  )
}

function IconAction({ label, onClick, destructive, children }: { label: string; onClick: () => void; destructive?: boolean; children: React.ReactNode }) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={cn('text-muted-foreground', destructive ? 'hover:text-destructive' : 'hover:text-foreground')}
    >
      {children}
    </Button>
  )
}

export function AppearanceSettings() {
  const { showToast } = useToast()
  const showConfirm = useDialogStore(s => s.showConfirm)
  const customThemes = useThemeStore(s => s.customThemes)
  const { setTheme, addCustomThemes, deleteCustomTheme } = useThemeStore()

  const customIds = new Set(customThemes.map(t => t.id))

  // Stored themes that failed validation were dropped on load, and the next save
  // writes the filtered list back — say so rather than losing them silently.
  const warnedRef = useRef(false)
  useEffect(() => {
    if (warnedRef.current) return
    const dropped = droppedCustomThemes()
    if (dropped.length === 0) return
    warnedRef.current = true
    showToast({
      title: dropped.length === 1 ? 'A saved theme was skipped' : `${dropped.length} saved themes were skipped`,
      description: dropped.join(' '),
      status: 'error',
    })
  }, [showToast])

  const importThemes = useCallback(async () => {
    let files: Array<{ name: string; text: string }> | null
    try {
      files = await openTextFiles([{ name: 'Theme', extensions: ['json'] }])
    } catch {
      showToast({ title: 'Import failed', description: 'Could not read those files.', status: 'error' })
      return
    }
    if (!files) return

    // Parse everything before saving anything, so one bad file never leaves a half-imported batch.
    const themes: ThemeDefinition[] = []
    const problems: string[] = []
    for (const file of files) {
      try { themes.push(parseThemeJson(file.text)) } catch (e) { problems.push(`${file.name}: ${String((e as Error).message ?? e)}`) }
    }
    // Later files in the batch win on a duplicate id.
    const unique = [...new Map(themes.map(t => [t.id, t])).values()]
    let saved: ThemeDefinition[] = []
    if (unique.length > 0) {
      try {
        addCustomThemes(unique)
        saved = unique
      } catch (e) {
        problems.push(String((e as Error).message ?? e))
      }
    }

    if (saved.length > 0) {
      const last = saved[saved.length - 1]
      setTheme(last.id)
      showToast({
        title: saved.length === 1 ? 'Theme imported' : `${saved.length} themes imported`,
        description: `"${last.name}" is now active.`,
        status: 'success',
      })
    }
    if (problems.length > 0) {
      showToast({ title: 'Some files were skipped', description: problems.join(' '), status: 'error' })
    }
  }, [addCustomThemes, setTheme, showToast])

  const exportTheme = (theme: ThemeDefinition) => download(`${theme.id}.json`, themeToJson(theme))

  const removeTheme = async (theme: ThemeDefinition) => {
    const ok = await showConfirm({
      title: 'Delete theme',
      message: `Delete "${theme.name}"? Export it first if you want to keep the file.`,
    })
    if (ok) deleteCustomTheme(theme.id)
  }

  return (
    <>
      <DialogSection title="APPEARANCE" firstSection>
        <ZoomRow />
        {isTauri() && (
          <>
            <DialogSeparator />
            <TransparentBackgroundRow />
          </>
        )}
      </DialogSection>

      <DialogSection title="COLOR SCHEME" itemId="settings-appearance-color-scheme">
        <AppearanceModeCards />
      </DialogSection>

      <DialogSection
        title="THEMES"
        itemId="settings-appearance-themes"
        actions={
          <Button variant="ghost" onClick={importThemes} className="gap-1.5">
            <Icon icon={Upload01Icon} size="md" /> Import
          </Button>
        }
      >
        <ThemeCssRow />
        <ThemeCards
          actions={preview => (
            <>
              <IconAction label={`Export ${preview.name}`} onClick={() => exportTheme(preview)}>
                <Icon icon={Download01Icon} size="sm" />
              </IconAction>
              {customIds.has(preview.id) && (
                <IconAction label={`Delete ${preview.name}`} onClick={() => void removeTheme(preview)} destructive>
                  <Icon icon={TrashIcon} size="sm" />
                </IconAction>
              )}
            </>
          )}
        />
      </DialogSection>
    </>
  )
}

/** Interface scale, shared with the onboarding appearance step. */
export function ZoomRow() {
  const zoom = useZoom()
  return (
    <DialogRow label="Zoom" itemId="settings-appearance-zoom" description="Scale the whole interface, including terminal text (50% – 200%)">
      <div className="flex items-center gap-1">
        <Button
          variant="outline"
          size="icon"
          onClick={() => zoomBy(-ZOOM_STEP)}
          disabled={zoom <= ZOOM_MIN}
          aria-label="Zoom out"
        >
          <Icon icon={MinusIcon} />
        </Button>
        <span className="w-12 text-center text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
        <Button
          variant="outline"
          size="icon"
          onClick={() => zoomBy(ZOOM_STEP)}
          disabled={zoom >= ZOOM_MAX}
          aria-label="Zoom in"
        >
          <Icon icon={PlusIcon} />
        </Button>
      </div>
    </DialogRow>
  )
}

/** System / Light / Dark, each painting the active theme; a theme that ships
 *  one mode only pins the choice. */
export function AppearanceModeCards({ showHints = true }: { showHints?: boolean }) {
  const { theme: mode, resolvedTheme, setTheme: setMode } = useTheme()
  const themeId = useThemeStore(s => s.theme)
  const customThemes = useThemeStore(s => s.customThemes)

  const active = themeForMode(themeId, resolvedTheme, customThemes)
  const pinned = findThemes(themeId, customThemes).length === 1 && active.appearance !== undefined

  return (
    <div className="grid grid-cols-3 gap-2">
      {MODES.map(({ value, label, description, icon }) => (
        <PreviewCard
          key={value}
          label={label}
          selected={mode === value}
          disabled={pinned}
          hint={showHints ? (pinned ? 'Pinned by theme' : description) : undefined}
          onSelect={() => setMode(value)}
          badge={<Icon icon={icon} size="sm" className="shrink-0 text-muted-foreground" />}
        >
          {value === 'system' ? (
            // Half light, half dark: the two previews share one frame.
            <div className="relative">
              <ThemePreview theme={themeForMode(themeId, 'light', customThemes)} />
              <ThemePreview
                theme={themeForMode(themeId, 'dark', customThemes)}
                className="absolute inset-0 [clip-path:polygon(0_0,100%_0,100%_100%)]"
              />
            </div>
          ) : (
            <ThemePreview theme={themeForMode(themeId, value, customThemes)} />
          )}
        </PreviewCard>
      ))}
    </div>
  )
}

/** Desktop-only: let the desktop show through the app's main background (70% alpha). */
function TransparentBackgroundRow() {
  const transparentBackground = useSettingsStore(s => s.transparentBackground)
  const alpha = useSettingsStore(s => s.transparentBackgroundAlpha)
  return (
    <DialogRow
      label="Transparent Background"
      itemId="settings-appearance-transparent-background"
      description="Let the desktop show through the main background. Desktop app only."
    >
      <div className="flex items-center gap-2">
        {transparentBackground && (
          <div className="w-45">
            <InlineSlider
              aria-label="Background Opacity"
              format={(v) => `${v}%`}
              value={Math.round(alpha * 100)}
              onValueChange={(v) => useSettingsStore.getState().setTransparentBackgroundAlpha(v / 100)}
              min={10}
              max={100}
              step={5}
            />
          </div>
        )}
        <Switch
          checked={transparentBackground}
          onCheckedChange={v => useSettingsStore.getState().setTransparentBackground(v)}
        />
      </div>
    </DialogRow>
  )
}

/** Whether a theme's own CSS block may override the app's styles. */
export function ThemeCssRow() {
  const themeCssEnabled = useThemeStore(s => s.themeCssEnabled)
  const setThemeCssEnabled = useThemeStore(s => s.setThemeCssEnabled)
  return (
    <DialogRow
      label="Theme Extra CSS"
      itemId="settings-appearance-theme-extra-css"
      description="Themes may ship a CSS block that overrides the app's own styles. Turn this off if a theme breaks the interface."
    >
      <Switch checked={themeCssEnabled} onCheckedChange={setThemeCssEnabled} />
    </DialogRow>
  )
}

/** Every theme as a painted card; `actions` adds the per-theme buttons that
 *  Settings needs (export, delete) and onboarding does not. */
export function ThemeCards({ actions }: { actions?: (theme: ThemeDefinition) => React.ReactNode }) {
  const { resolvedTheme } = useTheme()
  const themeId = useThemeStore(s => s.theme)
  const customThemes = useThemeStore(s => s.customThemes)
  const setTheme = useThemeStore(s => s.setTheme)

  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-3">
      {themeChoices(customThemes).map(c => {
        // A theme not written for the current mode still previews, in its own pinned mode.
        const entries = findThemes(c.id, customThemes)
        const preview = entries.find(t => (t.appearance ?? resolvedTheme) === resolvedTheme) ?? entries[0]
        const pinnedToOne = entries.length === 1 && preview.appearance !== undefined
        return (
          <PreviewCard
            key={c.id}
            label={c.name}
            selected={themeId === c.id}
            onSelect={() => setTheme(c.id)}
            hint={pinnedToOne ? `${preview.appearance} only` : undefined}
            actions={actions?.(preview)}
          >
            <ThemePreview theme={preview} />
          </PreviewCard>
        )
      })}
    </div>
  )
}
