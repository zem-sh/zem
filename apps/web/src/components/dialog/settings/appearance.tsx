import { useCallback } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import { CheckIcon, Download01Icon, MinusIcon, MonitorIcon, MoonIcon, PlusIcon, Sun03Icon, TrashIcon, Upload01Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { useToast } from '@/components/toast-provider'
import { useTheme } from '@/components/theme-provider'
import { useThemeStore, type ThemeModeSetting } from '@/store/theme-store'
import { useDialogStore } from '@/store/dialog-store'
import { openTextFiles } from '@/lib/platform'
import { ZOOM_MAX, ZOOM_MIN, ZOOM_STEP, useZoom, zoomBy } from '@/lib/zoom'
import { findThemes, parseThemeJson, themeChoices, themeForMode, themeToJson, type ThemeDefinition } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { DialogSection, DialogRow } from '../shared'
import { ThemePreview } from './theme-preview'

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
    <div className={cn("flex min-w-0 flex-col bg-background/40 rounded-lg",

      selected ? 'ring-1 ring-primary' : 'ring-1 ring-border hover:bg-background/60',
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
  const { theme: mode, resolvedTheme, setTheme: setMode } = useTheme()
  const themeId = useThemeStore(s => s.theme)
  const customThemes = useThemeStore(s => s.customThemes)
  const { setTheme, addCustomThemes, deleteCustomTheme } = useThemeStore()
  const zoom = useZoom()

  const active = themeForMode(themeId, resolvedTheme, customThemes)
  const pinned = findThemes(themeId, customThemes).length === 1 && active.appearance !== undefined
  const choices = themeChoices(customThemes)
  const customIds = new Set(customThemes.map(t => t.id))

  const importThemes = useCallback(async () => {
    let texts: string[] | null
    try {
      texts = await openTextFiles([{ name: 'Theme', extensions: ['json'] }])
    } catch {
      showToast({ title: 'Import failed', description: 'Could not read those files.', status: 'error' })
      return
    }
    if (!texts) return

    // Parse everything before saving anything, so one bad file never leaves a half-imported batch.
    const themes: ThemeDefinition[] = []
    const problems: string[] = []
    for (const text of texts) {
      try { themes.push(parseThemeJson(text)) } catch (e) { problems.push(String((e as Error).message ?? e)) }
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
    <div className="space-y-2">
      <DialogSection title="APPEARANCE">
        <DialogRow label="Zoom" description="Scale the whole interface, including terminal text (50% – 200%)">
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              onClick={() => zoomBy(-ZOOM_STEP)}
              disabled={zoom <= ZOOM_MIN}
              aria-label="Zoom out"
            >
              <HugeiconsIcon icon={MinusIcon} />
            </Button>
            <span className="w-12 text-center text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
            <Button
              variant="outline"
              size="icon"
              onClick={() => zoomBy(ZOOM_STEP)}
              disabled={zoom >= ZOOM_MAX}
              aria-label="Zoom in"
            >
              <HugeiconsIcon icon={PlusIcon} />
            </Button>
          </div>
        </DialogRow>
      </DialogSection>

      <DialogSection title="COLOR SCHEME" firstSection={false}>
        <div className="grid grid-cols-3 gap-2">
          {MODES.map(({ value, label, description, icon }) => (
            <PreviewCard
              key={value}
              label={label}
              selected={mode === value}
              disabled={pinned}
              hint={pinned ? 'Pinned by theme' : description}
              onSelect={() => setMode(value)}
              badge={<HugeiconsIcon icon={icon} className="size-3 shrink-0  text-muted-foreground" />}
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
      </DialogSection>

      <DialogSection
        title="THEMES"
        firstSection={false}
        actions={
          <Button variant="ghost" size="sm" onClick={importThemes} className="h-7 gap-1.5 px-2 text-[11px]">
            <HugeiconsIcon icon={Upload01Icon} className="size-3.5" /> Import
          </Button>
        }
      >
        <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-3">
          {choices.map(c => {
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
                actions={
                  <>
                    <IconAction label={`Export ${c.name}`} onClick={() => exportTheme(preview)}>
                      <HugeiconsIcon icon={Download01Icon} className="size-3" />
                    </IconAction>
                    {customIds.has(c.id) && (
                      <IconAction label={`Delete ${c.name}`} onClick={() => void removeTheme(preview)} destructive>
                        <HugeiconsIcon icon={TrashIcon} className="size-3" />
                      </IconAction>
                    )}
                  </>
                }
              >
                <ThemePreview theme={preview} />
              </PreviewCard>
            )
          })}
        </div>
      </DialogSection>
    </div>
  )
}
