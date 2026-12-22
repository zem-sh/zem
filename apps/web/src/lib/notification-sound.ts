/**
 * Built-in notification sounds. The clips are bundled under `public/sounds` so
 * every preset works offline in the browser and the Tauri shell.
 */

export type NotificationSoundId = 'ding' | 'chime' | 'bell' | 'pop' | 'marimba'

export const DEFAULT_NOTIFICATION_SOUND: NotificationSoundId = 'ding'

export const notificationSounds: ReadonlyArray<{ id: NotificationSoundId; name: string }> = [
  { id: 'ding', name: 'Ding' },
  { id: 'chime', name: 'Chime' },
  { id: 'bell', name: 'Bell' },
  { id: 'pop', name: 'Pop' },
  { id: 'marimba', name: 'Marimba' },
]

const SOUND_FILES: Record<NotificationSoundId, string> = {
  ding: '/sounds/ding.mp3',
  chime: '/sounds/chime.mp3',
  bell: '/sounds/bell.mp3',
  pop: '/sounds/pop.mp3',
  marimba: '/sounds/marimba.mp3',
}

const audioCache = new Map<NotificationSoundId, HTMLAudioElement>()

function getAudio(id: NotificationSoundId): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null
  let audio = audioCache.get(id)
  if (audio === undefined) {
    audio = new Audio(SOUND_FILES[id])
    audio.preload = 'auto'
    audioCache.set(id, audio)
  }
  return audio
}

if (typeof Audio !== 'undefined') {
  for (const sound of notificationSounds) getAudio(sound.id)
}

function resolveSoundId(id: string | undefined): NotificationSoundId {
  return id && id in SOUND_FILES ? (id as NotificationSoundId) : DEFAULT_NOTIFICATION_SOUND
}

/** Play one of the built-in notification sounds. Safe to call when audio is unavailable. */
export function playNotificationSound(id?: string): void {
  const audio = getAudio(resolveSoundId(id))
  if (audio === null) return
  try {
    audio.currentTime = 0
  } catch {
    // Metadata may not be ready yet; play() still starts the clip from the beginning.
  }
  // Audio can be blocked by autoplay policy or unavailable; a missing ding must
  // never break notification handling.
  void audio.play().catch(() => {})
}
