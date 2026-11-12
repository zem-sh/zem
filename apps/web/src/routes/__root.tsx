import { AppSidebar } from '@/components/app-sidebar';
import { CommandPalette } from '@/components/command-palette';
import { SettingsDialog } from '@/components/dialog';
import { KeybindingsHelp } from '@/components/keybindings-help';
import { WelcomeScreen } from '@/components/welcome-screen';
import { Overview } from '@/components/overview';
import { useEffect, useState } from 'react';
import { useWorkspace } from '@/lib/queries';
import { ConfirmDialog } from '@/lib/confirm-dialog';
import { TextEditDialog } from '@/lib/text-edit-dialog';
import { KeyCaptureDialog } from '@/components/key-capture-dialog';
import { PendingSequenceIndicator } from '@/components/pending-sequence-indicator';
import { FlashMode } from '@/components/flash-mode';
import { CoreMissingNotice } from '@/components/core-missing-notice';
import { Onboarding } from '@/components/onboarding';
import { ContextMenu } from '@/components/ui/context-menu';
import { Index } from './index';
import { useConnectionStore, loadWorkspaceIntoStore } from '@/store/connection-store';
import { initializeKeybindings } from '@/lib/keybinding-init';
import { getConfig } from '@/lib/config';
import { setupTitleSync } from '@/lib/tab-title';
import { useZenModeStore } from '@/store/zen-mode-store';

export function RootLayout() {
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const isEmpty = !activeWorkspace
  const zen = useZenModeStore(s => s.zen)
  const [keybindingsOpen, setKeybindingsOpen] = useState(false)
  const [onboardingOpen, setOnboardingOpen] = useState(
    () => !getConfig().general.onboardingComplete
  )
  const { data: activeWorkspaceData } = useWorkspace(
    !isEmpty ? activeWorkspace!.workspaceId : undefined
  )

  // The palette can reopen the tour after it has been completed.
  useEffect(() => {
    const handler = () => setOnboardingOpen(true)
    window.addEventListener('show-onboarding', handler)
    return () => window.removeEventListener('show-onboarding', handler)
  }, [])

  // Keep browser tab title in sync with the active pane → active project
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

  useEffect(() => {
    if (!activeWorkspaceData || !activeWorkspace) return
    loadWorkspaceIntoStore({
      version: 5,
      focusedWsId: activeWorkspaceData.focused_project_id ?? null,
      focusedTabId: activeWorkspaceData.focused_tab_id ?? null,
      focusedPaneId: activeWorkspaceData.focused_pane_id ?? null,
    })
  }, [activeWorkspaceData, activeWorkspace])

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
    <div className='relative w-full flex h-dvh backdrop-blur-sm overflow-hidden'>
      {!isEmpty && !zen && <AppSidebar />}
      <div className="relative z-30 flex-1 min-w-0 h-full">
        {isEmpty ? <WelcomeScreen /> : <Index />}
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
      {!isEmpty && <CoreMissingNotice />}
    </div>
  )
}
