import { AppSidebar } from '@/components/app-sidebar';
import { CommandPalette } from '@/command-palette';
import { SettingsDialog } from '@/components/dialog';
import { KeybindingsHelp } from '@/components/keybindings-help';
import { PANE_KEYBINDINGS_EVENT } from '@zem-sh/pane';
import { Overview } from '@/components/overview';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/lib/confirm-dialog';
import { TextEditDialog } from '@/lib/text-edit-dialog';
import { KeyCaptureDialog } from '@/components/key-capture-dialog';
import { PendingSequenceIndicator } from '@/components/pending-sequence-indicator';
import { FlashMode } from '@/components/flash-mode';
import { CoreMissingNotice } from '@/components/core-missing-notice';
import { Onboarding } from '@/components/onboarding';
import { Index } from './index';
import { initializeKeybindings } from '@/lib/keybinding-init';
import { needsOnboarding } from '@/lib/config';
import { setupTitleSync } from '@/lib/tab-title';
import { useZenModeStore } from '@/store/zen-mode-store';
import { useConnectionStore } from '@/store/connection-store';
import { ServerDialog } from '@/components/dialog/server-dialog';
import { Button } from '@zem-sh/ui';
import { ContextMenu } from '@/components/context-menu'

export function RootLayout() {
  const zen = useZenModeStore(s => s.zen)
  const activeServerId = useConnectionStore(s => s.activeServerId)
  const connectedServerIds = useConnectionStore(s => s.connectedServerIds)
  const [keybindingsOpen, setKeybindingsOpen] = useState(false)
  // A pane can ask for the reference scoped to its own bindings; `null` is the
  // whole app.
  const [keybindingsPaneId, setKeybindingsPaneId] = useState<number | null>(null)
  const [serverDialogOpen, setServerDialogOpen] = useState(false)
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

  // First run (and the palette's "Welcome tour") replaces the whole shell with
  // the onboarding page instead of covering it with a dialog.
  if (onboardingOpen) {
    return (
      <>
        <Onboarding onDone={() => setOnboardingOpen(false)} />
        {/* Mounted here too: the leader-key recorder opens from the onboarding page. */}
        <KeyCaptureDialog />
      </>
    )
  }

  return (
    <div className='relative w-full flex h-[var(--app-vh)] backdrop-blur-sm overflow-hidden'>
      {!zen && <AppSidebar />}
      <div className="relative z-30 flex-1 min-w-0 h-full">
        {hasConnection ? (
          <Index />
        ) : (
          <NoServerConnected onAddServer={() => setServerDialogOpen(true)} />
        )}
      </div>
      <CommandPalette />
      <SettingsDialog />
      <ServerDialog open={serverDialogOpen} onOpenChange={setServerDialogOpen} />
      <KeybindingsHelp open={keybindingsOpen} onOpenChange={setKeybindingsOpen} paneId={keybindingsPaneId} />
      <Overview />
      <ConfirmDialog />
      <TextEditDialog />
      <KeyCaptureDialog />
      <ContextMenu />
      <PendingSequenceIndicator />
      <FlashMode />
      <CoreMissingNotice />
    </div>
  )
}

/** Shown instead of the workspace while no server is connected. */
function NoServerConnected({ onAddServer }: { onAddServer: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 bg-secondary border-l border-border px-6 text-center">
      <img src="/icon-512.png" alt="Zem" className="h-16 w-16 opacity-40 select-none" draggable={false} />
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Connect to a Zem server</h2>
        <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
          Zem is a client — it needs a server, local on this machine or somewhere on your network.
        </p>
      </div>
      <Button onClick={onAddServer}>Add a server</Button>
    </div>
  )
}
