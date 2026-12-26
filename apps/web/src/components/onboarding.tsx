import { useEffect, useState } from 'react'
import { BellIcon, CheckIcon, ChevronLeft, ChevronRightIcon, Download01Icon, Edit03Icon } from '@hugeicons/core-free-icons'
import { useToast } from '@/components/toast-provider'
import { usePaneStatusStore } from '@/store/pane-status-store'
import { useLeaderStore } from '@/store/leader-store'
import { useDialogStore } from '@/store/dialog-store'
import { useKeymapStore } from '@/store/keymap-store'
import { canManageExtensions, isTauri } from '@/lib/platform'
import { installCoreExtensionAndReload } from '@/lib/pane-setup'
import { saveConfig, updateConfig } from '@/lib/config'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { KEYMAP_PRESETS, type KeymapProfile } from '@/lib/keymap-presets'
import { useRegistrySnapshot, formatChord, chordEquals } from '@zem-sh/keybinding'
import {
  getHostNotificationPermission,
  requestHostNotificationPermission,
  type HostNotificationPermission,
} from '@/lib/notifications'
import { cn } from '@/lib/utils'
import { ServerStep } from '@/components/onboarding-server-step'
import { DialogSection } from '@/components/dialog/shared'
import {
  AppearanceModeCards,
  ThemeCards,
} from '@/components/dialog/settings/appearance'
import {
  Icon,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Kbd,
  KbdGroup,
} from '@zem-sh/ui'

const STEPS = [
  {
    title: 'Welcome',
    description: 'Set up Zem.',
  },
  {
    title: 'Servers',
    description: 'Connect to a server, local or remote.',
  },
  {
    title: 'Keybindings',
    description: 'Pick a preset and a leader key.',
  },
  {
    title: 'Appearance',
    description: 'Pick a mode and a theme.',
  },
  {
    title: 'Notifications',
    description: 'Alerts while Zem is in the background.',
  },
  {
    title: 'Core extension',
    description: "The bundle that provides Zem's core panes.",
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

function ShortcutRow({ label, description, keys }: { label: string; description?: string; keys: string[] | null }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 transition-colors hover:bg-accent/50">
      <div>
        <div className="text-xs font-medium text-foreground">{label}</div>
        {description && <p className="mt-0.5 text-[11px] text-muted-foreground">{description}</p>}
      </div>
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
  const installable = canManageExtensions()

  const label =
    status === 'ok' ? 'Installed'
      : status === 'core-extension-missing' ? 'Not installed'
        : status === 'core-addon-missing' ? 'Missing on server'
          : 'Waiting for a server'

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between rounded-lg bg-accent/30 p-4 transition-colors hover:bg-accent/50">
        <div className="flex items-center gap-3">
          <div
            className={cn(
              'flex size-8 items-center justify-center rounded-full',
              status === 'ok' ? 'bg-green-500/15 text-green-800 dark:text-green-400' : 'bg-muted text-muted-foreground',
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
          <Icon icon={Download01Icon} className={cn('size-3.5', installing && 'animate-pulse')} />
          {installing ? 'Installing…' : 'Install core extension'}
        </Button>
      )}

      {status === 'core-addon-missing' && (
        <p className="text-xs text-muted-foreground">
          The server has no core addon (sh.zem.base). It installs on server startup.
        </p>
      )}

      {status === 'core-extension-missing' && !installable && (
        <p className="text-xs text-muted-foreground">
          This host cannot install extensions. Put the bundle in{' '}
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
 * First-run onboarding, mounted by __root.tsx over the app shell. Configures
 * the server, keybindings, appearance, notifications and the core extension,
 * then records `general.onboardingComplete`. Dismissing it (Escape, outside
 * press, Skip) counts as finishing.
 */
export function OnboardingDialog({ open, onDone }: { open: boolean; onDone: () => void }) {
  const [step, setStep] = useState(0)
  const profile = useKeymapStore(s => s.profile)
  const setProfile = useKeymapStore(s => s.setProfile)
  const leaderKey = useLeaderStore(s => s.leaderKey)
  const setLeaderKey = useLeaderStore(s => s.setLeaderKey)
  const showKeyCapture = useDialogStore(s => s.showKeyCapture)
  const { showToast } = useToast()
  const { bindings } = useRegistrySnapshot(getKeybindingEngine().registry)
  const [permission, setPermission] = useState<HostNotificationPermission | null>(null)

  useEffect(() => {
    if (step !== 4) return
    let cancelled = false
    void getHostNotificationPermission().then(next => {
      if (!cancelled) setPermission(next)
    })
    return () => {
      cancelled = true
    }
  }, [step])

  // The dialog stays mounted between openings, so start over each time.
  useEffect(() => {
    if (open) setStep(0)
  }, [open])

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
    return binding.keys.map(chord =>
      leaderKey.some(leader => chordEquals(leader, chord)) ? 'Leader' : formatChord(chord).join(''),
    )
  }

  const selectPreset = (next: KeymapProfile) => {
    setProfile(next)
  }

  const editLeader = async () => {
    const recorded = await showKeyCapture({
      label: 'Leader key',
      current: leaderKey,
      allowModifiers: true,
      singleChord: true,
    })
    if (!recorded || recorded.length === 0) return
    const chord = recorded[0]!
    if (recorded.length !== 1) {
      showToast({
        title: 'Invalid leader',
        description: 'Pick a single key or key combination.',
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

  return (
    <Dialog open={open} onOpenChange={next => { if (!next) void complete() }}>
      {/* Fixed height: the chrome must not resize as steps change length. */}
      <DialogContent
        showCloseButton={false}
        className="h-[min(36rem,calc(var(--app-vh)-2rem))] gap-0 bg-background p-0 sm:max-w-2xl"
      >
        <DialogTitle className="sr-only">Set up Zem</DialogTitle>
        <DialogDescription className="sr-only">{STEPS[step]!.description}</DialogDescription>

        <header className="shrink-0 px-5 pt-5 sm:px-8 sm:pt-6">
          <ol aria-label="Setup progress" className="grid grid-cols-6 gap-2">
            {STEPS.map((item, i) => (
              <li key={item.title} aria-current={i === step ? 'step' : undefined}>
                <div className={cn('mb-2 h-1 rounded-full transition-colors', i <= step ? 'bg-foreground' : 'bg-muted')} />
              </li>
            ))}
          </ol>
        </header>

        {/* The footer floats over the dialog, so the scroll area ends above it:
            48px buttons + 10px offset + air, on every step. */}
        <main className="min-h-0 flex-1 overflow-y-auto px-5 pb-24 pt-5 sm:px-8">
          <div className="w-full">
            <div className="mb-2">
              <div className="text-[11px] text-muted-foreground">
                Step {step + 1} of {STEPS.length}
              </div>
              {/* The first step is the hero; its own heading is the title. */}
              {step > 0 && (
                <>
                  <h1 className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">{STEPS[step]!.title}</h1>
                  <p className="mt-1.5 text-sm text-muted-foreground">{STEPS[step]!.description}</p>
                </>
              )}
            </div>

            <div className="space-y-4">
              {step === 0 && (
                <div className="flex flex-col items-center py-6 text-center">
                  <img src="/icon-192.png" alt="ZeM app icon" width={80} height={80} className="size-20 object-contain" />
                  <h2 className="mt-5 text-2xl font-semibold tracking-tight">Zem, Your Remote Dev Environment</h2>
                  <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
                    Zem is your remote dev environment: servers, shortcuts, appearance, notifications and the core extension.
                  </p>
                </div>
              )}

              {step === 1 && <ServerStep />}

              {step === 5 && (
                <>
                  <ExtensionStatus />
                  <p className="text-xs text-muted-foreground">
                    This bundle provides Zem's core panes. You can install other extensions later from
                    Settings; each adds its own panes.
                  </p>
                </>
              )}

              {step === 2 && (
                <div className="space-y-2">
                  <DialogSection title="KEYMAP" flush className="rounded-lg border-0 bg-transparent">
                    <div className="grid grid-cols-3 gap-2">
                      {PRESET_OPTIONS.map(option => (
                        <button
                          key={option.id}
                          onClick={() => selectPreset(option.id)}
                          aria-pressed={profile === option.id}
                          className={cn(
                            'flex flex-col items-stretch justify-start rounded-lg bg-accent/30 p-2.5 text-left transition-colors hover:bg-accent/50',
                            profile === option.id && 'ring-1 ring-primary',
                          )}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-xs font-medium">{option.label}</span>
                            {profile === option.id && <Icon icon={CheckIcon} size="md" className="shrink-0 text-primary" />}
                          </div>
                          <div className="mt-1 text-[11px] leading-snug text-muted-foreground">
                            {option.description}
                          </div>
                        </button>
                      ))}
                    </div>

                  </DialogSection>

                  <div className="flex items-center justify-between rounded-lg bg-card px-3 py-2.5 transition-colors hover:bg-accent/50">
                    <div>
                      <div className="text-xs font-medium text-foreground">Leader</div>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">Prefix for multi-key shortcuts</p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="icon-sm" onClick={editLeader} title="Change leader key">
                        <Icon icon={Edit03Icon} size="sm" className="text-muted-foreground" />
                      </Button>
                      <KbdGroup>
                        {leaderKey.map((chord, i) => (
                          <Kbd key={i}>{formatChord(chord).join('')}</Kbd>
                        ))}
                      </KbdGroup>
                    </div>
                  </div>

                  <DialogSection title="EVERYDAY SHORTCUTS" flush className="rounded-lg border-0 bg-transparent">
                    <div className="divide-y divide-border overflow-hidden rounded-lg bg-accent/30">
                      <ShortcutRow label="Command palette" description="Search and run commands" keys={keysOf('global:command-palette')} />
                      <ShortcutRow label="Overview" description="Show every session" keys={keysOf('global:toggle-overview')} />
                      <ShortcutRow label="New tab" description="Add a tab to the current session (needs write access)" keys={keysOf('layout:new-tab')} />
                      <ShortcutRow label="All shortcuts" description="List every keybinding" keys={keysOf('global:keybindings-help')} />
                      <ShortcutRow label="Settings" description="Appearance, keybindings and extensions" keys={keysOf('global:settings')} />
                    </div>
                  </DialogSection>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-2">
                  <DialogSection title="COLOR SCHEME" flush className="rounded-lg border-0 bg-transparent">
                    <AppearanceModeCards showHints={false} />
                  </DialogSection>
                  <DialogSection title="THEMES" flush className="rounded-lg border-0 bg-transparent">
                    <ThemeCards />
                  </DialogSection>
                </div>
              )}

              {step === 4 && (
                <>
                  <div className="flex items-center justify-between rounded-lg bg-accent/30 p-4 transition-colors hover:bg-accent/50">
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
                      ? `Alerts go to ${channel} while Zem is in the background.`
                      : permission === 'denied'
                        ? 'Notifications are blocked. Allow them for Zem in your browser or system settings.'
                        : permission === 'unsupported'
                          ? 'This host has no system notifications. Toasts still appear while Zem is open.'
                          : `Get alerts through ${channel} while Zem is in the background.`}
                  </p>

                  {permission !== 'granted' && permission !== 'unsupported' && (
                    <Button className="w-full" onClick={() => void enableNotifications()}>
                      <Icon icon={BellIcon} size="md" />
                      Enable notifications
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        </main>

        <DialogFooter className="shrink-0 space-x-1 fixed bottom-2.5 right-2.5 flex-row items-center justify-between sm:justify-between">
          {/* Skip exists only on the first step; from then on the left slot is Back. */}
          {step > 0 ? (
            <Button variant='outline' size='icon-xl' aria-label="Back" onClick={() => setStep(s => s - 1)}>
              <Icon icon={ChevronLeft} size='3xl' />
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => void complete()} disabled={saving}>
              Skip
            </Button>
          )}
          <div className="flex items-center">
            {last ? (
              <Button size='icon-xl' aria-label="Get started" onClick={() => void complete()} disabled={saving}>
                <Icon icon={CheckIcon} size='3xl' />
              </Button>
            ) : (
              <Button className="" size='icon-xl' onClick={() => setStep(s => s + 1)}>
                <Icon icon={ChevronRightIcon} size='3xl' />
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
