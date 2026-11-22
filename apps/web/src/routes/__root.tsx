import { AppSidebar } from '@/components/app-sidebar';
import { CommandPalette } from '@/components/command-palette';
import { SettingsDialog } from '@/components/dialog';
import { KeybindingsHelp } from '@/components/keybindings-help';
import { Overview } from '@/components/overview';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/lib/confirm-dialog';
import { TextEditDialog } from '@/lib/text-edit-dialog';
import { KeyCaptureDialog } from '@/components/key-capture-dialog';
import { PendingSequenceIndicator } from '@/components/pending-sequence-indicator';
import { FlashMode } from '@/components/flash-mode';
import { CoreMissingNotice } from '@/components/core-missing-notice';
import { Onboarding } from '@/components/onboarding';
import { ContextMenu } from '@/components/ui/context-menu';
import { Index } from './index';
import { initializeKeybindings } from '@/lib/keybinding-init';
import { needsOnboarding } from '@/lib/config';
import { setupTitleSync } from '@/lib/tab-title';
import { useZenModeStore } from '@/store/zen-mode-store';
import { useConnectionStore } from '@/store/connection-store';

export function RootLayout() {
  const zen = useZenModeStore(s => s.zen)
  const activeServerId = useConnectionStore(s => s.activeServerId)
  const [keybindingsOpen, setKeybindingsOpen] = useState(false)
  const [onboardingOpen, setOnboardingOpen] = useState(() => needsOnboarding())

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
    const handler = () => setKeybindingsOpen(prev => !prev)
    window.addEventListener('toggle-keybindings-help', handler)

    return () => {
      window.removeEventListener('toggle-keybindings-help', handler)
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
        {activeServerId ? (
          <Index />
        ) : (
          <div className="flex flex-col h-full bg-secondary border-l border-border pl-2">
            <div className="flex flex-1 min-h-0 mt-2 items-center justify-center rounded-lg">
              <img src="/icon-512.png" alt="Zem" className="h-24 w-24 opacity-40 select-none" draggable={false} />
            </div>
          </div>
        )}
      </div>
      <CommandPalette />
      <SettingsDialog />
      <KeybindingsHelp open={keybindingsOpen} onOpenChange={setKeybindingsOpen} />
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
