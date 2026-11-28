import { useTheme } from '@/components/theme-provider'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { RangeSlider } from '@/components/motion/range-slider'
import { useSettingsStore } from '@/store/settings-store'
import { Switch } from '@/components/ui/switch'
import { DialogSection, DialogRow, DialogSeparator, ColorPickerField, borderSizeLabels } from '../shared'
import { useThemeVariantStore } from '@/store/theme-store'
import { getThemeColors, themeVariants } from '@/lib/theme'
import { Button } from '@/components/ui/button'
import { HugeiconsIcon } from '@hugeicons/react'
import { MinusIcon, PlusIcon, RotateCcwIcon, VolumeHighIcon } from '@hugeicons/core-free-icons'
import { getConfig, updateConfig } from '@/lib/config'
import { ZOOM_MAX, ZOOM_MIN, ZOOM_STEP, setZoom, useZoom, zoomBy } from '@/lib/zoom'
import { getHostNotificationPermission, requestHostNotificationPermission, sendHostNotification, type HostNotificationPermission } from '@/lib/notifications'
import { DEFAULT_NOTIFICATION_SOUND, notificationSounds, playNotificationSound } from '@/lib/notification-sound'
import { isTauri } from '@/lib/platform'
import { useEffect, useState } from 'react'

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
  const [notificationPermission, setNotificationPermission] = useState<HostNotificationPermission | null>(null)
  const [inAppNotifications, setInAppNotifications] = useState(getConfig().general.inAppNotifications !== false)
  const [systemNotifications, setSystemNotifications] = useState(getConfig().general.systemNotifications !== false)
  const [notificationSound, setNotificationSound] = useState(getConfig().general.notificationSound !== false)
  const [notificationSoundId, setNotificationSoundId] = useState(getConfig().general.notificationSoundId ?? DEFAULT_NOTIFICATION_SOUND)
  const checkNotificationPermission = async () => setNotificationPermission(await getHostNotificationPermission())
  useEffect(() => { void checkNotificationPermission() }, [])
  const enableSystemNotifications = async () => {
    const permission = await requestHostNotificationPermission()
    setNotificationPermission(permission)
    if (permission === 'granted') updateConfig('general', 'systemNotifications', true)
  }
  const { theme, resolvedTheme, setTheme } = useTheme()
  const variant = useThemeVariantStore(s => s.variant)
  const setVariant = useThemeVariantStore(s => s.setVariant)
  const customColors = useThemeVariantStore(s => s.customColors)
  const borderSize = useSettingsStore(s => s.borderSize)
  const paneBackgroundColor = useSettingsStore(s => s.paneBackgroundColor)
  const backgroundColor = useSettingsStore(s => s.backgroundColor)
  const layoutBackground = useSettingsStore(s => s.layoutBackground)
  const activePaneOpacity = useSettingsStore(s => s.activePaneOpacity)
  const inactivePaneOpacity = useSettingsStore(s => s.inactivePaneOpacity)
  const leaderHintMode = useSettingsStore(s => s.leaderHintMode)
  const defaultPaneWidth = useSettingsStore(s => s.defaultPaneWidth)
  const showPaneHeaders = useSettingsStore(s => s.showPaneHeaders)
  const layoutAnimations = useSettingsStore(s => s.layoutAnimations)
  const activeBorderColor = useSettingsStore(s => s.activeBorderColor)
  const inactiveBorderColor = useSettingsStore(s => s.inactiveBorderColor)
  const zoom = useZoom()
  const tabBarMode = useSettingsStore(s => s.tabBarMode)
  const statusBarMode = useSettingsStore(s => s.statusBarMode)

  const handleColorChange = (cssVar: string) => (v: string) => {
    setCssVar(cssVar, v)
    saveCustomColor(cssVar, v)
  }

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

    const defaultPaneColor = getThemeColors(variant, resolvedTheme)?.['--pane']
    if (defaultPaneColor) setCssVar('--pane', defaultPaneColor)
    useThemeVariantStore.getState().resetCustomColor('--pane')
  }

  const paneSettingsChanged =
    !showPaneHeaders || !layoutAnimations || borderSize !== 1 || defaultPaneWidth !== 0.5 ||
    activePaneOpacity !== 100 || inactivePaneOpacity !== 60 || activeBorderColor !== '' ||
    inactiveBorderColor !== '' || paneBackgroundColor !== '' || customColors['--pane'] !== undefined

  const resetGeneralSettings = () => {
    setTheme('dark')
    setVariant('default')
    setZoom(1)
    useSettingsStore.getState().setLeaderHintMode('compact')
    useSettingsStore.getState().setBackgroundColor('')
    useSettingsStore.getState().setLayoutBackground('')

    const defaults = getThemeColors('default', 'dark')
    for (const cssVar of ['--background', '--secondary'] as const) {
      const defaultValue = defaults?.[cssVar]
      if (defaultValue) setCssVar(cssVar, defaultValue)
      useThemeVariantStore.getState().resetCustomColor(cssVar)
    }
  }

  const generalSettingsChanged =
    theme !== 'dark' || variant !== 'default' || leaderHintMode !== 'compact' ||
    zoom !== 1 || backgroundColor !== '' || layoutBackground !== '' ||
    customColors['--background'] !== undefined || customColors['--secondary'] !== undefined

  return (
    <div className="space-y-2">
      <DialogSection
        title="GENERAL"
        actions={generalSettingsChanged ? (
          <Button variant="ghost" size="sm" onClick={resetGeneralSettings} className="h-7 gap-1.5 px-2 text-[11px]">
            <HugeiconsIcon icon={RotateCcwIcon} className="size-3.5" /> Reset to default
          </Button>
        ) : undefined}
      >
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
        <DialogRow label="Background Color" description="Custom background color override">
          <ColorPickerField value={getCssVar('--background')} onChange={handleColorChange('--background')} themeVar="--background" />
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
        <DialogSeparator />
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

      <DialogSection title="BARS">
        <DialogRow label="Floating Tab Bar" description="Reveal the tab bar on hover instead of keeping it docked">
          <Switch
            checked={tabBarMode === 'floating'}
            onCheckedChange={v => useSettingsStore.getState().setTabBarMode(v ? 'floating' : 'normal')}
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Floating Status Bar" description="Reveal the status bar on hover instead of keeping it docked">
          <Switch
            checked={statusBarMode === 'floating'}
            onCheckedChange={v => useSettingsStore.getState().setStatusBarMode(v ? 'floating' : 'normal')}
          />
        </DialogRow>
      </DialogSection>

      <DialogSection title="NOTIFICATIONS">
        <DialogRow label="In app notifications" description="Show notification toasts while Zem is open">
          <Switch checked={inAppNotifications} onCheckedChange={value => { setInAppNotifications(value); updateConfig('general', 'inAppNotifications', value) }} />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Notification sound" description="Play a sound when a new notification arrives">
          <Switch
            checked={notificationSound}
            onCheckedChange={value => {
              setNotificationSound(value)
              updateConfig('general', 'notificationSound', value)
              if (value) playNotificationSound(notificationSoundId)
            }}
          />
        </DialogRow>
        {notificationSound && (
          <>
            <DialogSeparator />
            <DialogRow label="Sound" description="Sound played for new notifications">
              <div className="flex items-center gap-2">
                <Select
                  value={notificationSoundId}
                  onValueChange={value => {
                    const soundId = String(value)
                    setNotificationSoundId(soundId)
                    updateConfig('general', 'notificationSoundId', soundId)
                    playNotificationSound(soundId)
                  }}
                >
                  <SelectTrigger className="w-40">
                    <SelectValue placeholder="Notification sound" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {notificationSounds.map(sound => (
                        <SelectItem key={sound.id} value={sound.id}>{sound.name}</SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Preview notification sound"
                  onClick={() => playNotificationSound(notificationSoundId)}
                >
                  <HugeiconsIcon icon={VolumeHighIcon} />
                </Button>
              </div>
            </DialogRow>
          </>
        )}
        <DialogSeparator />
        <DialogRow label={isTauri() ? 'System notifications' : 'Browser notifications'} description={isTauri() ? 'Show alerts in the macOS notification center while Zem is in the background' : 'Show browser alerts while Zem is in the background'}>
          <div className="flex items-center gap-2">
            {notificationPermission === 'granted' ? <span className="text-[11px] text-muted-foreground">Allowed</span> : null}
            <Switch checked={systemNotifications} onCheckedChange={value => {
              setSystemNotifications(value)
              updateConfig('general', 'systemNotifications', value)
              if (value && notificationPermission !== 'granted') void enableSystemNotifications()
            }} />
          </div>
        </DialogRow>
        {notificationPermission !== 'granted' && systemNotifications && (
          <>
            <DialogSeparator />
            <DialogRow label="Notification permission" description={notificationPermission === 'denied' ? 'Permission is blocked. Allow notifications for Zem in system settings.' : notificationPermission === 'unsupported' ? 'This host does not support native notifications.' : 'Allow Zem to show native notifications when it is in the background.'}>
              {notificationPermission !== 'denied' && notificationPermission !== 'unsupported' && <Button variant="outline" size="sm" onClick={() => void enableSystemNotifications()}>Enable</Button>}
            </DialogRow>
          </>
        )}
        {notificationPermission === 'granted' && systemNotifications && (
          <>
            <DialogSeparator />
            <DialogRow label="Test notification" description="Send a test alert through the native notification center">
              <Button variant="outline" size="sm" onClick={() => void sendHostNotification({ title: 'Zem notifications are working', body: 'Native notifications are enabled.' })}>Send test</Button>
            </DialogRow>
          </>
        )}
      </DialogSection>

      <DialogSection
        title="PANE"
        actions={paneSettingsChanged ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={resetPaneSettings}
            className="h-7 gap-1.5 px-2 text-[11px]"
          >
            <HugeiconsIcon icon={RotateCcwIcon} className="size-3.5" /> Reset to default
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
