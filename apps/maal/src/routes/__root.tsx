import { AppSidebar } from '@/components/app-sidebar';
import { CommandPalette } from '@/components/command-palette';
import { SettingsDialog } from '@/components/dialog';
import { KeybindingsHelp } from '@/components/keybindings-help';
import { WelcomeScreen } from '@/components/welcome-screen';
import { Overview } from '@/components/overview';
import { useLayoutStore } from '@/store/layout-store';
import { useSettingsStore } from '@/store/settings-store';
import { useAppearanceStore } from '@/store/appearance-store';
import { useCommandPaletteStore } from '@/store/command-palette-store';
import { useEffect, useState, useMemo } from 'react';
import { registerGlobalActions, globalShortcuts } from '@/lib/shortcuts';
import { createWorkspace } from '@/lib/queries';
import { ConfirmDialog } from '@/lib/confirm-dialog';
import { TextEditDialog } from '@/lib/text-edit-dialog';
import { ContextMenu } from '@/components/ui/context-menu';
import { convertFileSrc } from '@tauri-apps/api/core';
import { Index } from './index';

export function RootLayout() {
  const {
    workspaces,
    toggleOverview, selectWorkspaceByIndex,
  } = useLayoutStore()
  const backgroundType = useAppearanceStore(s => s.backgroundType)
  const background = useAppearanceStore(s => s.background)
  const toggleCommandPalette = useCommandPaletteStore(s => s.toggleOpen)
  const isEmpty = workspaces.length === 0
  const [keybindingsOpen, setKeybindingsOpen] = useState(false)

  const backgroundStyle = useMemo(() => {
    if (!background) return undefined
    if (backgroundType === 'solid') {
      return { backgroundColor: background }
    }
    if (backgroundType === 'gradient') {
      return { backgroundImage: background }
    }
    if (backgroundType === 'image') {
      return {
        backgroundImage: `url(${convertFileSrc(background)})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }
    }
    return undefined
  }, [backgroundType, background])

  // Register global shortcut actions with the centralized registry
  useEffect(() => {
    const { setOpen: setSettingsOpen, setTab: setSettingsTab } = useSettingsStore.getState()
    registerGlobalActions({
      toggleOverview,
      setSettingsOpen,
      setSettingsTab,
      setKeybindingsOpen,
      newWorkspace: () => createWorkspace(`untitled ${workspaces.length + 1}`).catch(() => { }),
      selectWorkspaceByIndex,
      toggleCommandPalette,
    })
  }, [toggleOverview, selectWorkspaceByIndex, toggleCommandPalette, workspaces.length])

  // Global shortcuts: dispatched from centralized registry
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      const meta = e.metaKey || e.ctrlKey
      if (!meta) return

      // ⌘O always toggles overview, even when it's already open
      if (e.key.toLowerCase() === 'o' && !e.shiftKey) {
        e.preventDefault()
        toggleOverview()
        return
      }

      // Skip other shortcuts while overview owns the keyboard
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

  useEffect(() => {
    const root = document.documentElement
    root.classList.add('backdrop-blur-xl')
    return () => {
      root.classList.remove('backdrop-blur-xl')
    }
  }, [])

  return <div className='relative w-full flex h-screen backdrop-blur-sm  overflow-hidden'>
    {!isEmpty && <AppSidebar />}
    <div className="relative bg-playground z-30 flex-1 h-full" style={backgroundStyle}>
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
