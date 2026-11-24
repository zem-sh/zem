import { isTauri } from './platform'

import { windowIsFocused } from './window-focus'

export interface HostNotification {
  title: string
  body?: string
}

export type HostNotificationPermission = 'granted' | 'denied' | 'default' | 'unsupported'

/**
 * Host notifications are for the case the page cannot cover: the app is not in
 * front of the user. A focused window already shows the in-app toast.
 */
function appIsInForeground(): boolean {
  return document.visibilityState === 'visible' && windowIsFocused()
}

function tauriNotifications() {
  return import('@tauri-apps/plugin-notification')
}

/** Current permission of the host's notification channel. */
export async function getHostNotificationPermission(): Promise<HostNotificationPermission> {
  if (isTauri()) {
    try {
      const { isPermissionGranted } = await tauriNotifications()
      return (await isPermissionGranted()) ? 'granted' : 'default'
    } catch {
      return 'unsupported'
    }
  }
  if (typeof Notification === 'undefined') return 'unsupported'
  return Notification.permission
}

/** Ask the host for notification permission. No-op when already granted/denied. */
export async function requestHostNotificationPermission(): Promise<HostNotificationPermission> {
  if (isTauri()) {
    try {
      const { isPermissionGranted, requestPermission } = await tauriNotifications()
      if (await isPermissionGranted()) return 'granted'
      return (await requestPermission()) === 'granted' ? 'granted' : 'denied'
    } catch {
      return 'unsupported'
    }
  }
  if (typeof Notification === 'undefined') return 'unsupported'
  if (Notification.permission === 'granted') return 'granted'
  if (Notification.permission === 'denied') return 'denied'
  return (await Notification.requestPermission()) as HostNotificationPermission
}

/** Chrome/Web Notification API — the browser host's native channel. */
async function showBrowserNotification(notification: HostNotification): Promise<void> {
  if (typeof Notification === 'undefined') return
  if (await getHostNotificationPermission() !== 'granted') return
  new Notification(notification.title, { body: notification.body })
}

/** OS notification center — the desktop host's native channel. */
async function showTauriNotification(notification: HostNotification): Promise<void> {
  if (await getHostNotificationPermission() !== 'granted') return
  const { sendNotification } = await tauriNotifications()
  sendNotification({ title: notification.title, body: notification.body })
}

/** Show a notification through the host's native channel regardless of focus. */
export async function sendHostNotification(notification: HostNotification): Promise<void> {
  try {
    if (isTauri()) await showTauriNotification(notification)
    else await showBrowserNotification(notification)
  } catch (error) {
    console.warn('[notifications] host notification failed:', error)
  }
}

/** Show a native alert only when the app is in the background. */
export async function showHostNotification(notification: HostNotification): Promise<void> {
  if (appIsInForeground()) return
  await sendHostNotification(notification)
}
