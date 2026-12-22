import { useSettingsStore } from '@/store/settings-store'
import { DialogSection, DialogRow, DialogSeparator } from '../shared'
import { VolumeHighIcon } from '@hugeicons/core-free-icons'
import { getConfig, updateConfig } from '@/lib/config'
import { getHostNotificationPermission, requestHostNotificationPermission, sendHostNotification, type HostNotificationPermission } from '@/lib/notifications'
import { DEFAULT_NOTIFICATION_SOUND, notificationSounds, playNotificationSound } from '@/lib/notification-sound'
import { isTauri } from '@/lib/platform'
import { useEffect, useState } from 'react'
import { Button, Icon, Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue, Switch } from '@zem-sh/ui'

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
  const tabBarMode = useSettingsStore(s => s.tabBarMode)
  const statusBarMode = useSettingsStore(s => s.statusBarMode)

  return (
    <>
      <DialogSection title="BARS" firstSection>
        <DialogRow label="Floating Tab Bar" itemId="settings-general-tab-bar" description="Reveal the tab bar on hover instead of keeping it docked">
          <Switch
            checked={tabBarMode === 'floating'}
            onCheckedChange={v => useSettingsStore.getState().setTabBarMode(v ? 'floating' : 'normal')}
          />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Floating Status Bar" itemId="settings-general-status-bar" description="Reveal the status bar on hover instead of keeping it docked">
          <Switch
            checked={statusBarMode === 'floating'}
            onCheckedChange={v => useSettingsStore.getState().setStatusBarMode(v ? 'floating' : 'normal')}
          />
        </DialogRow>
      </DialogSection>

      <DialogSection title="NOTIFICATIONS">
        <DialogRow label="In app notifications" itemId="settings-general-in-app-notifications" description="Show notification toasts while Zem is open">
          <Switch checked={inAppNotifications} onCheckedChange={value => { setInAppNotifications(value); updateConfig('general', 'inAppNotifications', value) }} />
        </DialogRow>
        <DialogSeparator />
        <DialogRow label="Notification sound" itemId="settings-general-notification-sound" description="Play a sound when a new notification arrives">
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
            <DialogRow label="Sound" itemId="settings-general-notification-sound-select" description="Sound played for new notifications">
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
                  <Icon icon={VolumeHighIcon} />
                </Button>
              </div>
            </DialogRow>
          </>
        )}
        <DialogSeparator />
        <DialogRow label={isTauri() ? 'System notifications' : 'Browser notifications'} itemId="settings-general-system-notifications" description={isTauri() ? 'Show alerts in the macOS notification center while Zem is in the background' : 'Show browser alerts while Zem is in the background'}>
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
            <DialogRow label="Notification permission" itemId="settings-general-notification-permission" description={notificationPermission === 'denied' ? 'Permission is blocked. Allow notifications for Zem in system settings.' : notificationPermission === 'unsupported' ? 'This host does not support native notifications.' : 'Allow Zem to show native notifications when it is in the background.'}>
              {notificationPermission !== 'denied' && notificationPermission !== 'unsupported' && <Button variant="outline" size="sm" onClick={() => void enableSystemNotifications()}>Enable</Button>}
            </DialogRow>
          </>
        )}
        {notificationPermission === 'granted' && systemNotifications && (
          <>
            <DialogSeparator />
            <DialogRow label="Test notification" itemId="settings-general-test-notification" description="Send a test alert through the native notification center">
              <Button variant="outline" size="sm" onClick={() => void sendHostNotification({ title: 'Zem notifications are working', body: 'Native notifications are enabled.' })}>Send test</Button>
            </DialogRow>
          </>
        )}
      </DialogSection>
    </>
  )
}
