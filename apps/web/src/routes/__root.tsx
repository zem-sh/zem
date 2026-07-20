import { AppSidebar } from '@/components/app-sidebar';
import { CommandPalette } from '@/components/command-palette';
import { SettingsDialog } from '@/components/dialog';
import { KeybindingsHelp } from '@/components/keybindings-help';
import { WelcomeScreen } from '@/components/welcome-screen';
import { Overview } from '@/components/overview';
import { useLayoutStore } from '@/store/layout-store';
import { useSettingsStore } from '@/store/settings-store';
import { useCommandPaletteStore } from '@/store/command-palette-store';
import { useEffect, useState } from 'react';
import { registerGlobalActions, globalShortcuts } from '@/lib/shortcuts';
import { createProject, useWorkspace } from '@/lib/queries';
import { ConfirmDialog } from '@/lib/confirm-dialog';
import { TextEditDialog } from '@/lib/text-edit-dialog';
import { ContextMenu } from '@/components/ui/context-menu';
import { Index } from './index';
import { useConnectionStore, loadWorkspaceIntoStore } from '@/store/connection-store';

export function RootLayout() {
  const {
    projects,
    toggleOverview, selectProjectByIndex,
  } = useLayoutStore()
  const toggleCommandPalette = useCommandPaletteStore(s => s.toggleOpen)
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const isEmpty = !activeWorkspace
  const [keybindingsOpen, setKeybindingsOpen] = useState(false)

  useEffect(() => {
    const { setSettingsOpen, setSettingsTab } = useSettingsStore.getState()
    registerGlobalActions({
      toggleOverview,
      setSettingsOpen,
      setSettingsTab,
      setKeybindingsOpen,
      newProject: () => createProject(`untitled ${projects.length + 1}`).catch(() => { }),
      selectProjectByIndex: selectProjectByIndex,
      toggleCommandPalette,
    })
  }, [toggleOverview, selectProjectByIndex, toggleCommandPalette, projects.length])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      const meta = e.metaKey || e.ctrlKey
      if (!meta) return
      if (e.key.toLowerCase() === 'o' && !e.shiftKey) {
        e.preventDefault()
        toggleOverview()
        return
      }
      if (useLayoutStore.getState().overviewOpen) return
      for (const s of globalShortcuts) {
        if (!s.match(e)) continue
        e.preventDefault()
        s.action(e)
        return
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [toggleOverview])

  const { data: activeWorkspaceData } = useWorkspace(
    !isEmpty ? activeWorkspace!.workspaceId : undefined
  )

  useEffect(() => {
    if (!activeWorkspaceData || !activeWorkspace) return
    loadWorkspaceIntoStore({
      version: 5,
      focusedWsId: activeWorkspaceData.focused_project_id ?? null,
      focusedTabId: activeWorkspaceData.focused_tab_id ?? null,
      focusedPaneId: activeWorkspaceData.focused_pane_id ?? null,
    })
  }, [activeWorkspaceData?.id])

  return <div className='relative w-full flex h-screen backdrop-blur-sm overflow-hidden'>
    {!isEmpty && <AppSidebar />}
    <div className="relative z-30 flex-1 h-full">
      {isEmpty ? <WelcomeScreen /> : <Index />}
    </div>
    <CommandPalette />
    <SettingsDialog />
    <KeybindingsHelp open={keybindingsOpen} onOpenChange={setKeybindingsOpen} />
    <Overview />
    <ConfirmDialog />
    <TextEditDialog />
    <ContextMenu />
  </div>
}
