import { createRootRoute, Outlet } from '@tanstack/react-router'
import { AppSidebar } from '@/components/app-sidebar';
import { CommandPalette } from '@/components/command-palette';
import { SettingsDialog } from '@/components/settings-dialog';
import { KeybindingsHelp } from '@/components/keybindings-help';
import { WelcomeScreen } from '@/components/welcome-screen';
import { Overview } from '@/components/overview';
import { useTilingStore } from '@/store/tiling-store';
import { useSettingsStore } from '@/store/settings-store';
import { useSidebar } from '@/components/ui/sidebar';
import { useCommandPaletteStore } from '@/store/command-palette-store';
import { paneMetaRegistry } from '@maal/pane'
import { useEffect, useState } from 'react';
import { registerGlobalActions, globalShortcuts } from '@/lib/shortcuts';

const RootLayout = () => {
  const {
    padding, backgroundTransparency, noiseAmount, backgroundColor,
    workspaces, newWorkspace,
    toggleOverview, selectWorkspaceByIndex,
  } = useTilingStore()
  const { sidebarMode } = useSidebar()
  const toggleCommandPalette = useCommandPaletteStore(s => s.toggleOpen)
  const isEmpty = workspaces.length === 0
  const [keybindingsOpen, setKeybindingsOpen] = useState(false)

  // Register global shortcut actions with the centralized registry
  useEffect(() => {
    const { setOpen: setSettingsOpen, setTab: setSettingsTab } = useSettingsStore.getState()
    registerGlobalActions({
      toggleOverview,
      setSettingsOpen,
      setSettingsTab,
      setKeybindingsOpen,
      newWorkspace,
      selectWorkspaceByIndex,
      toggleCommandPalette,
    })
  }, [toggleOverview, newWorkspace, selectWorkspaceByIndex, toggleCommandPalette])

  // Track pane CWD changes from terminal OSC 7 PWD sequences
  useEffect(() => {
    const handler = (e: Event) => {
      const { paneId, cwd } = (e as CustomEvent).detail as { paneId: string; cwd: string }
      if (paneId != null && cwd) {
        paneMetaRegistry.set(paneId, { cwd })
      }
    }
    window.addEventListener('pane-cwd', handler)
    return () => window.removeEventListener('pane-cwd', handler)
  }, [])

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
      if (useTilingStore.getState().overviewOpen) return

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
    root.style.setProperty('--app-bg-pct', `${backgroundTransparency}%`)
    root.classList.add('backdrop-blur-xl')
    return () => {
      root.style.removeProperty('--app-bg-pct')
      root.classList.remove('backdrop-blur-xl')
    }
  }, [backgroundTransparency])

  useEffect(() => {
    const root = document.documentElement
    if (backgroundColor) {
      root.style.setProperty('--background', backgroundColor)
    } else {
      root.style.removeProperty('--background')
    }
    return () => { root.style.removeProperty('--background') }
  }, [backgroundColor])

  return <div className='relative w-full flex h-screen backdrop-blur-sm  overflow-hidden'>
    {!isEmpty && <AppSidebar />}
    {!isEmpty && sidebarMode === "floating" &&
      <div className='h-full' style={{ width: padding * 4 }}></div>
    }
    <div className="relative z-10 flex-1 h-full">
      {isEmpty ? <WelcomeScreen /> : <Outlet />}
    </div>
    {noiseAmount > 0 && (
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`,
          backgroundSize: '256px 256px',
          opacity: noiseAmount / 100,
          mixBlendMode: 'overlay',
        }}
      />
    )}
    <CommandPalette />
    <SettingsDialog />
    <KeybindingsHelp open={keybindingsOpen} onOpenChange={setKeybindingsOpen} />
    <Overview />
  </div>
}


export const Route = createRootRoute({ component: RootLayout })
