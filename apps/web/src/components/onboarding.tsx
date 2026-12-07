import { useEffect, useState } from 'react'
import { BellIcon, CheckIcon, Download01Icon, Edit03Icon } from '@hugeicons/core-free-icons'
import { useTheme } from '@/components/theme-provider'
import { useThemeStore } from '@/store/theme-store'
import { themeChoices } from '@/lib/theme'
import { useToast } from '@/components/toast-provider'
import { usePaneStatusStore } from '@/store/pane-status-store'
import { useLeaderStore } from '@/store/leader-store'
import { useDialogStore } from '@/store/dialog-store'
import { useKeymapStore } from '@/store/keymap-store'
import { canManageExtensions, isTauri } from '@/lib/platform'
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
import { ServerStep } from '@/components/onboarding-server-step'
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@zem-sh/ui'

const STEPS = [
  {
    title: 'Welcome',
    description: 'A few quick choices to make Zem your own.',
  },
  {
    title: 'Server',
    description: 'Connect to a Zem server — local on this machine, or remote.',
  },
  {
    title: 'Keybindings',
    description: 'Pick a preset, then tune the leader key to your hands.',
  },
  {
    title: 'Appearance',
    description: 'Make your workspace feel like yours. Changes preview instantly.',
  },
  {
    title: 'Notifications',
    description: 'Alerts from your servers, even when Zem is in the background.',
  },
  {
    title: 'Core extension',
    description: 'The pane bundle that gives Zem its terminal, notes and files.',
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
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div>
        <div className="text-xs font-medium text-foreground">{label}</div>
        {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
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
      <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4">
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
 * First-run onboarding, mounted by __root.tsx over the app shell. Configures
 * the server, keybindings, appearance, notifications and the core extension,
 * then records `general.onboardingComplete`. Dismissing it (Escape, outside
 * press, Skip) counts as finishing.
 */
export function OnboardingDialog({ open, onDone }: { open: boolean; onDone: () => void }) {
  const [step, setStep] = useState(0)
  const { theme, setTheme } = useTheme()
  const themeId = useThemeStore(s => s.theme)
  const customThemes = useThemeStore(s => s.customThemes)
  const setThemeId = useThemeStore(s => s.setTheme)
  const leaderKey = useLeaderStore(s => s.leaderKey)
  const setLeaderKey = useLeaderStore(s => s.setLeaderKey)
  const showKeyCapture = useDialogStore(s => s.showKeyCapture)
  const profile = useKeymapStore(s => s.profile)
  const setProfile = useKeymapStore(s => s.setProfile)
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
    <Dialog open={open} onOpenChange={next => { if (!next) void complete() }}>
      {/* Fixed height: the chrome must not resize as steps change length. */}
      <DialogContent
        showCloseButton={false}
        className="h-[min(36rem,calc(var(--app-vh)-2rem))] gap-0 bg-secondary p-0 sm:max-w-2xl"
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

        <main className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-8">
          <div className="w-full">
            <div className="mb-6">
              <div className="text-[11px] text-muted-foreground">
                Step {step + 1} of {STEPS.length}
              </div>
              <h1 className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">{STEPS[step]!.title}</h1>
              <p className="mt-1.5 text-sm text-muted-foreground">{STEPS[step]!.description}</p>
            </div>

            <div className="space-y-4">
              {step === 0 && (
                <div className="flex flex-col items-center py-6 text-center">
                  <img src="/icon-192.png" alt="ZeM app icon" width={80} height={80} className="size-20 object-contain" />
                  <h2 className="mt-5 text-2xl font-semibold tracking-tight">Your workspace, pane by pane.</h2>
                  <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
                    Set up your shortcuts, choose your appearance, and configure notifications.
                    Then get your core panes ready to use.
                  </p>
                </div>
              )}

              {step === 1 && <ServerStep />}

              {step === 5 && (
                <>
                  <ExtensionStatus />
                  <p className="text-xs text-muted-foreground">
                    Zem loads every pane from the core extension, served by this host rather than the
                    server. Without it the app opens but panes stay empty.
                  </p>
                </>
              )}

              {step === 2 && (
                <>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {PRESET_OPTIONS.map(option => (
                      <button
                        key={option.id}
                        onClick={() => selectPreset(option.id)}
                        aria-pressed={profile === option.id}
                        className={cn(
                          'rounded-xl border p-3 text-left transition-colors',
                          profile === option.id
                            ? 'border-foreground/30 bg-card'
                            : 'border-border hover:bg-card/60',
                        )}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium">{option.label}</span>
                          {profile === option.id && <Icon icon={CheckIcon} size="md" className="text-green-800 dark:text-green-400" />}
                        </div>
                        <div className="mt-1 text-[11px] leading-snug text-muted-foreground">
                          {option.description}
                        </div>
                      </button>
                    ))}
                  </div>

                  <div className="divide-y divide-border rounded-xl border border-border bg-card">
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
                          <Icon icon={Edit03Icon} size="sm" className="text-muted-foreground" />
                        </Button>
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-muted-foreground">
                    Current preset: {currentPreset?.label ?? 'Vim'}. Editing any shortcut switches to
                    Custom; everything stays editable later in Settings → Keybindings.
                  </p>
                  <h2 className="pt-2 text-sm font-medium">Everyday shortcuts</h2>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Press the keys in each sequence in order. These bindings reflect your preset and edits.
                    Try them after setup; layout shortcuts require an active workspace.
                  </p>
                  <div className="divide-y divide-border rounded-xl border border-border bg-background">
                    <ShortcutRow label="Command palette" description="Find commands without memorizing every binding." keys={keysOf('global:command-palette')} />
                    <ShortcutRow label="Overview" description="See your sessions at a glance." keys={keysOf('global:toggle-overview')} />
                    <ShortcutRow label="New tab" description="Organize work in the active session; requires edit access." keys={keysOf('layout:new-tab')} />
                    <ShortcutRow label="All shortcuts" description="Open the reference whenever you need a reminder." keys={keysOf('global:keybindings-help')} />
                    <ShortcutRow label="Settings" description="Revisit appearance and customize keybindings." keys={keysOf('global:settings')} />
                  </div>
                </>
              )}

              {step === 3 && (
                <>
                  <div className="grid grid-cols-3 gap-2" aria-label="Appearance mode">
                    {(['dark', 'light', 'system'] as const).map(mode => (
                      <Button key={mode} variant={theme === mode ? 'default' : 'outline'}
                        className="h-11 capitalize" aria-pressed={theme === mode} onClick={() => setTheme(mode)}>
                        {mode}
                      </Button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border p-4">
                    <div>
                      <label htmlFor="onboarding-theme" className="text-sm font-medium">Color scheme</label>
                      <p className="mt-1 text-xs text-muted-foreground">The same presets available in Settings.</p>
                    </div>
                    <Select value={themeId} onValueChange={setThemeId}>
                      <SelectTrigger id="onboarding-theme" className="w-45"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {themeChoices(customThemes).map(item => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </>
              )}

              {step === 4 && (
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
                      <Icon icon={BellIcon} size="md" />
                      Enable notifications
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        </main>

        <DialogFooter className="shrink-0 flex-row items-center justify-between border-t border-border px-5 py-4 sm:justify-between sm:px-8">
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
              <Button className="w-32" onClick={() => void complete()} disabled={saving}>Get started</Button>
            ) : (
              <Button className="w-32" onClick={() => setStep(s => s + 1)}>Next</Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
