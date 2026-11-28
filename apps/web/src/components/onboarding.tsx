import { useEffect, useState } from 'react'
import { Icon } from '@zem-sh/pane'
import { HugeiconsIcon } from '@hugeicons/react'
import { BellIcon, CheckIcon, Download01Icon, PencilIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { useToast } from '@/components/toast-provider'
import { usePaneStatusStore } from '@/store/pane-status-store'
import { useLeaderStore } from '@/store/leader-store'
import { useDialogStore } from '@/store/dialog-store'
import { useKeymapStore } from '@/store/keymap-store'
import { canInstallCoreExtension, isTauri } from '@/lib/platform'
import { installCoreExtensionAndReload } from '@/lib/pane-setup'
import { saveConfig, updateConfig } from '@/lib/config'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { getKeymapPreset, KEYMAP_PRESETS, type KeymapProfile } from '@/lib/keymap-presets'
import { useRegistrySnapshot, formatChord, isStandaloneModifier } from '@zem-sh/keybinding'
import {
  getHostNotificationPermission,
  requestHostNotificationPermission,
  type HostNotificationPermission,
} from '@/lib/notifications'
import { cn } from '@/lib/utils'

const STEPS = [
  {
    title: 'Core extension',
    description: 'The pane bundle that gives Zem its terminal, notes and files.',
  },
  {
    title: 'Keybindings',
    description: 'Pick a preset, then tune the leader key to your hands.',
  },
  {
    title: 'Notifications',
    description: 'Alerts from your servers, even when Zem is in the background.',
  },
] as const

const PRESET_OPTIONS: Array<{ id: KeymapProfile; label: string; description: string }> = [
  ...KEYMAP_PRESETS.map(preset => ({
    id: preset.id as KeymapProfile,
    label: preset.label,
    description: preset.description,
  })),
  {
    id: 'custom',
    label: 'Custom',
    description: 'Your own bindings, saved as you edit them.',
  },
]

const PERMISSION_LABEL: Record<HostNotificationPermission, string> = {
  granted: 'Enabled',
  denied: 'Blocked',
  default: 'Not enabled',
  unsupported: 'Unavailable',
}

function ShortcutRow({ label, keys }: { label: string; keys: string[] | null }) {
  return (
    <div className="flex items-center justify-between px-3 py-2.5">
      <span className="text-xs text-foreground">{label}</span>
      {keys && keys.length > 0 ? (
        <KbdGroup>
          {keys.map((key, i) => (
            <Kbd key={i}>{key}</Kbd>
          ))}
        </KbdGroup>
      ) : (
        <span className="text-[11px] text-muted-foreground">Not bound</span>
      )}
    </div>
  )
}

/** Core extension state for the active server, with a host-side install action. */
function ExtensionStatus() {
  const status = usePaneStatusStore(s => s.status)
  const installing = usePaneStatusStore(s => s.installing)
  const error = usePaneStatusStore(s => s.error)
  const installable = canInstallCoreExtension()

  const label =
    status === 'ok' ? 'Installed'
      : status === 'core-extension-missing' ? 'Not installed'
        : status === 'core-addon-missing' ? 'Missing on server'
          : 'Waiting for a server'

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4">
        <div className="flex items-center gap-3">
          <div
            className={cn(
              'flex size-8 items-center justify-center rounded-full',
              status === 'ok' ? 'bg-green-500/15 text-green-500' : 'bg-muted text-muted-foreground',
            )}
          >
            {status === 'ok' ? <Icon icon={CheckIcon} /> : <Icon icon={Download01Icon} />}
          </div>
          <div>
            <div className="text-sm font-medium">sh.zem.base</div>
            <div className="text-[11px] text-muted-foreground">Hosted in ~/.zem/extensions</div>
          </div>
        </div>
        <span className="text-[11px] text-muted-foreground">{label}</span>
      </div>

      {status === 'core-extension-missing' && installable && (
        <Button
          className="w-full"
          onClick={() => void installCoreExtensionAndReload()}
          disabled={installing}
        >
          <HugeiconsIcon icon={Download01Icon} className={cn('size-3.5', installing && 'animate-pulse')} />
          {installing ? 'Installing…' : 'Install core extension'}
        </Button>
      )}

      {status === 'core-addon-missing' && (
        <p className="text-xs text-muted-foreground">
          The server has no core addon (sh.zem.base). It installs on server startup — retry once the
          server can reach the network.
        </p>
      )}

      {status === 'core-extension-missing' && !installable && (
        <p className="text-xs text-muted-foreground">
          This host cannot install extensions. Place the core bundle in{' '}
          <span className="font-mono">~/.zem/extensions/sh.zem.base</span>.
        </p>
      )}

      {error && (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-[11px] text-destructive">
          {error}
        </div>
      )}
    </div>
  )
}

/**
 * First-run onboarding page, rendered by __root.tsx in place of the app shell
 * shell. Covers the three things a fresh install needs — the core pane
 * extension, a keybinding preset with an editable leader key, and host
 * notification permission — then records `general.onboardingComplete`.
 */
export function Onboarding({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0)
  const leaderKey = useLeaderStore(s => s.leaderKey)
  const setLeaderKey = useLeaderStore(s => s.setLeaderKey)
  const showKeyCapture = useDialogStore(s => s.showKeyCapture)
  const profile = useKeymapStore(s => s.profile)
  const setProfile = useKeymapStore(s => s.setProfile)
  const { showToast } = useToast()
  const { bindings } = useRegistrySnapshot(getKeybindingEngine().registry)
  const [permission, setPermission] = useState<HostNotificationPermission | null>(null)

  useEffect(() => {
    if (step !== 2) return
    let cancelled = false
    void getHostNotificationPermission().then(next => {
      if (!cancelled) setPermission(next)
    })
    return () => {
      cancelled = true
    }
  }, [step])

  const [saving, setSaving] = useState(false)

  const complete = async () => {
    if (saving) return
    setSaving(true)
    updateConfig('general', 'onboardingComplete', true)
    // Settings are saved on a debounce; write the flag out now and keep the
    // page up until the host confirms, so a reload right after onboarding
    // cannot drop it.
    const saved = await saveConfig()
    setSaving(false)
    if (!saved) {
      showToast({
        title: 'Settings were not saved',
        description: 'Zem could not write its configuration on this host, so onboarding may appear again next launch.',
        status: 'error',
      })
    }
    onDone()
  }

  const keysOf = (id: string): string[] | null => {
    const binding = bindings.find(b => b.id === id)
    if (!binding || binding.keys.length === 0) return null
    return binding.keys.map(chord => formatChord(chord).join(''))
  }

  const selectPreset = (next: KeymapProfile) => {
    setProfile(next)
    showToast({
      title: `${next === 'custom' ? 'Custom' : getKeymapPreset(next).label} keybindings`,
      description: 'Applied immediately.',
      status: 'success',
    })
  }

  const editLeader = async () => {
    const recorded = await showKeyCapture({ label: 'Leader key', current: leaderKey })
    if (!recorded || recorded.length === 0) return
    const chord = recorded[0]!
    if (recorded.length !== 1 || isStandaloneModifier(chord as any)) {
      showToast({
        title: 'Invalid leader',
        description: 'Pick a single key that is not a modifier.',
        status: 'error',
      })
      return
    }
    setLeaderKey([chord])
  }

  const enableNotifications = async () => {
    setPermission(await requestHostNotificationPermission())
  }

  const last = step === STEPS.length - 1
  const channel = isTauri() ? 'the system notification center' : 'browser notifications'
  const currentPreset = PRESET_OPTIONS.find(option => option.id === profile)

  return (
    <div className="relative flex h-[var(--app-vh)] w-full flex-col bg-background text-foreground">
      <header className="flex items-center justify-between px-4 pt-4 sm:px-6 sm:pt-6">
        <span className="text-[11px] font-medium uppercase tracking-[0.2em] text-muted-foreground">
          Zem
        </span>
        <div className="flex items-center gap-1.5">
          {STEPS.map((item, i) => (
            <span
              key={item.title}
              className={cn(
                'h-1 rounded-full transition-all',
                i === step ? 'w-6 bg-foreground' : 'w-2 bg-muted-foreground/30',
              )}
            />
          ))}
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 sm:py-10">
        <div className="mx-auto w-full max-w-xl">
          <div className="mb-6">
            <div className="text-[11px] text-muted-foreground">
              Step {step + 1} of {STEPS.length}
            </div>
            <h1 className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">{STEPS[step]!.title}</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">{STEPS[step]!.description}</p>
          </div>

          <div className="space-y-4">
            {step === 0 && (
              <>
                <ExtensionStatus />
                <p className="text-xs text-muted-foreground">
                  Zem loads every pane from the core extension, served by this host rather than the
                  server. Without it the app opens but panes stay empty.
                </p>
              </>
            )}

            {step === 1 && (
              <>
                <div className="grid gap-2 sm:grid-cols-3">
                  {PRESET_OPTIONS.map(option => (
                    <button
                      key={option.id}
                      onClick={() => selectPreset(option.id)}
                      className={cn(
                        'rounded-xl border p-3 text-left transition-colors',
                        profile === option.id
                          ? 'border-foreground/30 bg-card'
                          : 'border-border hover:bg-card/60',
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium">{option.label}</span>
                        {profile === option.id && <HugeiconsIcon icon={CheckIcon} className="size-3.5 text-green-500" />}
                      </div>
                      <div className="mt-1 text-[11px] leading-snug text-muted-foreground">
                        {option.description}
                      </div>
                    </button>
                  ))}
                </div>

                <div className="divide-y divide-border rounded-xl border border-border bg-card">
                  <ShortcutRow label="Command palette" keys={keysOf('global:command-palette')} />
                  <ShortcutRow label="All shortcuts" keys={keysOf('global:keybindings-help')} />
                  <ShortcutRow label="Settings" keys={keysOf('global:settings')} />
                  <div className="flex items-center justify-between px-3 py-2.5">
                    <div>
                      <div className="text-xs text-foreground">Leader key</div>
                      <div className="text-[11px] text-muted-foreground">
                        Prefix for multi-key shortcuts
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <KbdGroup>
                        {leaderKey.map((chord, i) => (
                          <Kbd key={i}>{formatChord(chord).join('')}</Kbd>
                        ))}
                      </KbdGroup>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={editLeader}
                        title="Change leader key"
                      >
                        <HugeiconsIcon icon={PencilIcon} className="size-3 text-muted-foreground" />
                      </Button>
                    </div>
                  </div>
                </div>

                <p className="text-xs text-muted-foreground">
                  Current preset: {currentPreset?.label ?? 'Vim'}. Editing any shortcut switches to
                  Custom; everything stays editable later in Settings → Keybindings.
                </p>
              </>
            )}

            {step === 2 && (
              <>
                <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4">
                  <div className="flex items-center gap-3">
                    <div className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground">
                      <Icon icon={BellIcon} />
                    </div>
                    <div>
                      <div className="text-sm font-medium">System notifications</div>
                      <div className="text-[11px] text-muted-foreground">
                        {isTauri() ? 'macOS notification center' : 'Browser notifications'}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    {permission ? PERMISSION_LABEL[permission] : 'Checking…'}
                  </span>
                </div>

                <p className="text-xs text-muted-foreground">
                  {permission === 'granted'
                    ? `Zem alerts you through ${channel} when something happens while the app is in the background.`
                    : permission === 'denied'
                      ? `Notifications are blocked. Allow them for Zem in your browser or system settings to get alerts through ${channel}.`
                      : permission === 'unsupported'
                        ? 'This host does not support system notifications. In-app toasts still appear while Zem is open.'
                        : `Get an alert through ${channel} when a notification arrives while Zem is in the background.`}
                </p>

                {permission !== 'granted' && permission !== 'unsupported' && (
                  <Button className="w-full" onClick={() => void enableNotifications()}>
                    <HugeiconsIcon icon={BellIcon} className="size-3.5" />
                    Enable notifications
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </main>

      <footer className="border-t border-border px-4 py-4 sm:px-6">
        <div className="mx-auto flex w-full max-w-xl items-center justify-between">
          <Button variant="ghost" onClick={() => void complete()} disabled={saving}>
            Skip
          </Button>
          <div className="flex items-center gap-2">
            {step > 0 && (
              <Button variant="outline" onClick={() => setStep(s => s - 1)}>
                Back
              </Button>
            )}
            {last ? (
              <Button onClick={() => void complete()} disabled={saving}>Get started</Button>
            ) : (
              <Button onClick={() => setStep(s => s + 1)}>Next</Button>
            )}
          </div>
        </div>
      </footer>
    </div>
  )
}
