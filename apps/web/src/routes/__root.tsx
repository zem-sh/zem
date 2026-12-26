import { AppSidebar } from '@/components/app-sidebar';
import { CommandPalette } from '@/command-palette';
import { SettingsDialog } from '@/components/dialog';
import { KeybindingsHelp } from '@/components/keybindings-help';
import { PANE_KEYBINDINGS_EVENT } from '@zem-sh/pane';
import { Overview } from '@/components/overview';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/lib/confirm-dialog';
import { TextEditDialog } from '@/lib/text-edit-dialog';
import { AddonOperationDialog } from '@/components/dialog/addon-operation-dialog';
import { KeyCaptureDialog } from '@/components/key-capture-dialog';
import { PendingSequenceIndicator } from '@/components/pending-sequence-indicator';
import { FlashMode } from '@/components/flash-mode';
import { CoreMissingNotice } from '@/components/core-missing-notice';
import { OnboardingDialog } from '@/components/onboarding';
import { Index } from './index';
import { initializeKeybindings } from '@/lib/keybinding-init';
import { needsOnboarding } from '@/lib/config';
import { setupTitleSync } from '@/lib/tab-title';
import { useZenModeStore } from '@/store/zen-mode-store';
import { useConnectionStore, syncConnectionsFromHost } from '@/store/connection-store';
import { probeHost, isHostProbeSettled, isHostLocal } from '@/lib/host';
import { useSettingsStore } from '@/store/settings-store';
import { Button, Icon } from '@zem-sh/ui';
import { PlusIcon, Settings01Icon } from '@hugeicons/core-free-icons';
import { ContextMenu } from '@/components/context-menu'
import { ZemDotGlyph } from '@/components/zem-dot-glyph'
import { ServersMenu } from '@/components/popover/presence-menu';

export function RootLayout() {
  const zen = useZenModeStore(s => s.zen)
  const activeServerId = useConnectionStore(s => s.activeServerId)
  const connectedServerIds = useConnectionStore(s => s.connectedServerIds)
  const [keybindingsOpen, setKeybindingsOpen] = useState(false)
  // A pane can ask for the reference scoped to its own bindings; `null` is the
  // whole app.
  const [keybindingsPaneId, setKeybindingsPaneId] = useState<number | null>(null)
  const [onboardingOpen, setOnboardingOpen] = useState(() => needsOnboarding())

  // The workspace only makes sense against a server that answered. A selected
  // id is not enough: an imported entry can point at a server that is not
  // running, and that belongs on "Connect to a Zem server" rather than an
  // empty workspace with a failure toast. ServerLoader connects before it
  // renders children, so this cannot flash — and a websocket hiccup does not
  // flip it, because reconnection goes through `reconnecting`, not `disconnect`.
  const hasConnection = activeServerId != null && connectedServerIds.includes(activeServerId)

  // The palette can reopen the tour after it has been completed.
  useEffect(() => {
    const handler = () => setOnboardingOpen(true)
    window.addEventListener('show-onboarding', handler)
    return () => window.removeEventListener('show-onboarding', handler)
  }, [])

  // Keep browser tab title in sync with the active pane → active session
  useEffect(() => {
    return setupTitleSync()
  }, [])

  // Initialize keybinding engine once
  useEffect(() => {
    const { cleanup, engine } = initializeKeybindings()

    // Any pointer interaction exits transient ZEM/ZEMX modes. Capture phase
    // ensures this still works inside dialogs, panes, and controls that stop
    // propagation. The clicked control continues its normal action afterward.
    const exitOnPointerDown = () => engine.exitTransientModes()
    document.addEventListener('pointerdown', exitOnPointerDown, true)

    // Listen for toggle keybindings help events
    const handler = () => {
      setKeybindingsPaneId(null)
      setKeybindingsOpen(prev => !prev)
    }
    window.addEventListener('toggle-keybindings-help', handler)

    // A pane asking for the reference scoped to its own bindings.
    const scoped = (e: Event) => {
      const paneId = (e as CustomEvent).detail?.paneId
      if (typeof paneId !== 'number') return
      setKeybindingsPaneId(paneId)
      setKeybindingsOpen(true)
    }
    window.addEventListener(PANE_KEYBINDINGS_EVENT, scoped)

    return () => {
      window.removeEventListener('toggle-keybindings-help', handler)
      window.removeEventListener(PANE_KEYBINDINGS_EVENT, scoped)
      document.removeEventListener('pointerdown', exitOnPointerDown, true)
      cleanup()
    }
  }, [])

  // First run (and the palette's "Welcome tour") opens the onboarding dialog
  // over the shell rather than replacing it.
  return (
    <div className='relative w-full flex h-[var(--app-vh)] backdrop-blur-sm overflow-hidden'>
      {!zen && hasConnection && <AppSidebar />}
      <div className="relative z-30 flex-1 min-w-0 h-full">
        {hasConnection ? (
          <Index />
        ) : (
          <NoServerConnected />
        )}
      </div>
      <CommandPalette />
      <SettingsDialog />
      <OnboardingDialog open={onboardingOpen} onDone={() => setOnboardingOpen(false)} />
      <KeybindingsHelp open={keybindingsOpen} onOpenChange={setKeybindingsOpen} paneId={keybindingsPaneId} />
      <Overview />
      <ConfirmDialog />
      <TextEditDialog />
      <AddonOperationDialog />
      <KeyCaptureDialog />
      <ContextMenu />
      <PendingSequenceIndicator />
      <FlashMode />
      <CoreMissingNotice />
    </div>
  )
}

/** Shown instead of the workspace while no server is connected. */
function NoServerConnected() {
  const [serversMenuOpen, setServersMenuOpen] = useState(false)
  const setSettingsOpen = useSettingsStore(s => s.setSettingsOpen)
  const setSettingsTab = useSettingsStore(s => s.setSettingsTab)
  // Disconnecting on purpose is a choice; this screen must not undo it.
  const hostDisconnectedId = useConnectionStore(s => s.hostDisconnectedId)

  // This screen also stands in for "the host could not be asked" — a probe that
  // failed while the page was reloading, or a server that came up after the app
  // did. Nothing else re-reads the host from here: the sidebar polls, but it is
  // only mounted once a server is connected. So ask again, backing off to a
  // slow poll, until something answers. A page that no host serves — or one
  // this machine cannot read the host surface of — answers that once and stops.
  useEffect(() => {
    if (hostDisconnectedId !== null) return
    let cancelled = false
    let timer: number | undefined
    let round = 0
    const tick = async () => {
      await probeHost({ force: true })
      await syncConnectionsFromHost()
      if (cancelled) return
      if (isHostProbeSettled() && !isHostLocal()) return
      timer = window.setTimeout(tick, Math.min(30_000, 3_000 * 2 ** round++))
    }
    void tick()
    return () => {
      cancelled = true
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [hostDisconnectedId])

  return (
    <div className="relative flex h-full items-center justify-center bg-background px-6">
      <div className="flex items-center gap-5">
        <ZemDotGlyph />
        <div className="flex flex-col items-start gap-4 text-left">
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">No server connected</p>
            <p className="text-xs leading-snug text-muted-foreground">
              Connect to a server to browse its sessions
            </p>
          </div>
          <ServersMenu
            side="top"
            align="start"
            open={serversMenuOpen}
            onOpenChange={setServersMenuOpen}
            trigger={
              <Button type="button">
                <Icon icon={PlusIcon} />
                Connect a server
              </Button>
            }
          />
        </div>
      </div>
      <Button
        type="button"
        variant="ghost"
        className="absolute bottom-2.5 left-2.5 text-muted-foreground hover:text-foreground"
        onClick={() => {
          setSettingsOpen(true)
          setSettingsTab('general')
        }}
      >
        <Icon icon={Settings01Icon} />
        Settings
      </Button>
    </div>
  )
}
