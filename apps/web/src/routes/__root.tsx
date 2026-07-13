import { AppSidebar } from '@/components/app-sidebar';
import { CommandPalette } from '@/components/command-palette';
import { SettingsDialog } from '@/components/dialog';
import { KeybindingsHelp } from '@/components/keybindings-help';
import { WelcomeScreen } from '@/components/welcome-screen';
import { Overview } from '@/components/overview';
import { useLayoutStore } from '@/store/layout-store';
import { useSettingsStore } from '@/store/settings-store';
import { useCommandPaletteStore } from '@/store/command-palette-store';
import { useEffect, useRef, useState } from 'react';
import { registerGlobalActions, globalShortcuts } from '@/lib/shortcuts';
import { createWorkspace } from '@/lib/queries';
import { ConfirmDialog } from '@/lib/confirm-dialog';
import { TextEditDialog } from '@/lib/text-edit-dialog';
import { ContextMenu } from '@/components/ui/context-menu';
import { Index } from './index';
import { useConnectionStore } from '@/store/connection-store';
import { useIsFetching } from '@tanstack/react-query';

export function RootLayout() {
  const {
    workspaces,
    toggleOverview, selectWorkspaceByIndex,
  } = useLayoutStore()
  const backgroundColor = useSettingsStore(s => s.backgroundColor)
  const backgroundTransparency = useSettingsStore(s => s.backgroundTransparency)
  const noiseAmount = useSettingsStore(s => s.noiseAmount)
  const toggleCommandPalette = useCommandPaletteStore(s => s.toggleOpen)
  const activeSession = useConnectionStore(s => s.activeSession)
  const isEmpty = !activeSession
  const [keybindingsOpen, setKeybindingsOpen] = useState(false)
  const fetchingCount = useIsFetching()
  const dismissedRef = useRef(false)
  const hasFetchedRef = useRef(false)

  useEffect(() => {
    if (fetchingCount > 0) hasFetchedRef.current = true
  }, [fetchingCount])



  // Register global shortcut actions with the centralized registry
  useEffect(() => {
    const { setSettingsOpen, setSettingsTab } = useSettingsStore.getState()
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

  useEffect(() => {
    const body = document.body
    if (backgroundColor) {
      const r = parseInt(backgroundColor.slice(1, 3), 16)
      const g = parseInt(backgroundColor.slice(3, 5), 16)
      const b = parseInt(backgroundColor.slice(5, 7), 16)
      body.style.backgroundColor = `rgba(${r}, ${g}, ${b}, ${backgroundTransparency / 100})`
    } else {
      body.style.backgroundColor = 'rgb(10, 10, 10)'
    }
    body.style.backdropFilter = noiseAmount > 0 ? `blur(${noiseAmount}px)` : ''
  }, [backgroundColor, backgroundTransparency, noiseAmount])

  useEffect(() => {
    if (dismissedRef.current || !hasFetchedRef.current || fetchingCount > 0) return
    dismissedRef.current = true
    requestAnimationFrame(() => {
      const loader = document.getElementById('app-loader')
      if (loader) {
        loader.style.opacity = '0'
        setTimeout(() => loader.remove(), 300)
      }
    })
  }, [fetchingCount])

  return <div className='relative w-full flex h-screen backdrop-blur-sm  overflow-hidden'>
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
