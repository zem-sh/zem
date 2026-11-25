/**
 * Notification sounds, synthesized with the Web Audio API so the app ships no
 * binary audio assets and every preset is available offline in the browser and
 * the Tauri shell.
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

interface Tone {
  /** Starting frequency in Hz. */
  frequency: number
  /** Frequency to glide to by the end of the tone. */
  endFrequency?: number
  /** Tone length in seconds. */
  duration: number
  type: OscillatorType
  /** Peak gain (0–1) before the master gain. */
  gain: number
  /** Offset from the start of the sound in seconds. */
  delay?: number
}

const SOUND_TONES: Record<NotificationSoundId, Tone[]> = {
  ding: [
    { frequency: 1046.5, duration: 0.7, type: 'sine', gain: 0.18 },
    { frequency: 2093, duration: 0.45, type: 'sine', gain: 0.05 },
  ],
  chime: [
    { frequency: 1046.5, duration: 0.9, type: 'sine', gain: 0.12 },
    { frequency: 1318.5, duration: 0.9, type: 'sine', gain: 0.1, delay: 0.12 },
    { frequency: 1568, duration: 1, type: 'sine', gain: 0.09, delay: 0.24 },
  ],
  bell: [
    { frequency: 659.25, duration: 1.4, type: 'triangle', gain: 0.14 },
    { frequency: 1318.5, duration: 1.1, type: 'sine', gain: 0.06 },
    { frequency: 1977.8, duration: 0.8, type: 'sine', gain: 0.035 },
  ],
  pop: [
    { frequency: 620, endFrequency: 140, duration: 0.12, type: 'sine', gain: 0.22 },
  ],
  marimba: [
    { frequency: 523.25, duration: 0.5, type: 'sine', gain: 0.16 },
    { frequency: 1046.5, duration: 0.35, type: 'sine', gain: 0.05 },
    { frequency: 783.99, duration: 0.5, type: 'sine', gain: 0.11, delay: 0.11 },
  ],
}

const MASTER_GAIN = 0.6

let audioContext: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (audioContext) return audioContext

  const Ctor =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null

  try {
    audioContext = new Ctor()
  } catch {
    return null
  }
  return audioContext
}

/** Resume a suspended context after the first user gesture (browser autoplay policy). */
function installAutoplayUnlock() {
  if (typeof window === 'undefined') return
  const unlock = () => {
    const ctx = getAudioContext()
    if (ctx?.state === 'suspended') void ctx.resume().catch(() => {})
    window.removeEventListener('pointerdown', unlock)
    window.removeEventListener('keydown', unlock)
  }
  window.addEventListener('pointerdown', unlock, { passive: true })
  window.addEventListener('keydown', unlock)
}

installAutoplayUnlock()

function resolveSoundId(id: string | undefined): NotificationSoundId {
  return id && id in SOUND_TONES ? (id as NotificationSoundId) : DEFAULT_NOTIFICATION_SOUND
}

function scheduleTones(ctx: AudioContext, tones: Tone[]) {
  const master = ctx.createGain()
  master.gain.value = MASTER_GAIN
  master.connect(ctx.destination)

  const start = ctx.currentTime
  for (const tone of tones) {
    const begin = start + (tone.delay ?? 0)
    const end = begin + tone.duration
    const oscillator = ctx.createOscillator()
    const envelope = ctx.createGain()

    oscillator.type = tone.type
    oscillator.frequency.setValueAtTime(tone.frequency, begin)
    if (tone.endFrequency) {
      oscillator.frequency.exponentialRampToValueAtTime(tone.endFrequency, end)
    }

    // Short attack, exponential decay. Values never hit zero because
    // exponential ramps cannot target 0.
    envelope.gain.setValueAtTime(0.0001, begin)
    envelope.gain.exponentialRampToValueAtTime(tone.gain, begin + 0.008)
    envelope.gain.exponentialRampToValueAtTime(0.0001, end)

    oscillator.connect(envelope)
    envelope.connect(master)
    oscillator.start(begin)
    oscillator.stop(end + 0.02)
  }

  // Tear the master node down once the longest tone has finished.
  const tail = Math.max(...tones.map(t => (t.delay ?? 0) + t.duration)) + 0.1
  window.setTimeout(() => master.disconnect(), tail * 1000)
}

/** Play one of the built-in notification sounds. Safe to call when audio is unavailable. */
export function playNotificationSound(id?: string): void {
  const ctx = getAudioContext()
  if (!ctx) return

  const tones = SOUND_TONES[resolveSoundId(id)]
  const play = () => {
    try {
      scheduleTones(ctx, tones)
    } catch {
      // Audio can be unavailable (closed context, restricted host); a missing
      // ding must never break notification handling.
    }
  }

  if (ctx.state === 'suspended') {
    void ctx.resume().then(play).catch(() => {})
  } else {
    play()
  }
}
