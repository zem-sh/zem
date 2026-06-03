import { createRootRoute, Outlet } from '@tanstack/react-router'
import { AppSidebar } from '@/components/app-sidebar';
import { CommandPalette } from '@/components/command-palette';
import { SettingsDialog } from '@/components/settings-dialog';
import { WelcomeScreen } from '@/components/welcome-screen';
import { Overview } from '@/components/overview';
import { useTilingStore } from '@/store/tiling-store';
import { useSettingsStore } from '@/store/settings-store';
import { useSidebar } from '@/components/ui/sidebar';
import { paneMeta } from '@maal/terminal-pane';
import { useEffect } from 'react';

const RootLayout = () => {
  const {
    padding, backgroundTransparency, backdropFilter, noiseAmount,
    workspaces, newWorkspace,
    toggleOverview, selectWorkspaceByIndex,
  } = useTilingStore()
  const { sidebarMode } = useSidebar()
  const isEmpty = workspaces.length === 0

  // Track pane CWD changes from terminal OSC 7 PWD sequences
  useEffect(() => {
    const handler = (e: Event) => {
      const { paneId, cwd } = (e as CustomEvent).detail as { paneId: string; cwd: string }
      if (paneId != null && cwd) {
        paneMeta.set(paneId, { cwd })
      }
    }
    window.addEventListener('pane-cwd', handler)
    return () => window.removeEventListener('pane-cwd', handler)
  }, [])

  // Global shortcuts: ⌘⇧N new workspace · ⌘, settings · ⌘O overview · ⌘1..9 jump
  useEffect(() => {
    const { setOpen: setSettingsOpen, setTab: setSettingsTab } = useSettingsStore.getState()
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      const meta = e.metaKey || e.ctrlKey
      if (!meta) return
      const key = e.key.toLowerCase()
      const isOverviewOpen = useTilingStore.getState().overviewOpen
      // ⌘O always toggles overview, even when it's already open
      if (key === 'o' && !e.shiftKey) {
        e.preventDefault()
        toggleOverview()
        return
      }
      // Skip other shortcuts while overview owns the keyboard
      if (isOverviewOpen) return
      if (e.shiftKey && key === 'n') {
        e.preventDefault()
        newWorkspace()
      } else if (key === ',' && !e.shiftKey) {
        e.preventDefault()
        setSettingsOpen(true)
        setSettingsTab('general')
      } else if (!e.shiftKey && /^[1-9]$/.test(key)) {
        e.preventDefault()
        selectWorkspaceByIndex(parseInt(key, 10) - 1)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [newWorkspace, toggleOverview, selectWorkspaceByIndex])

  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--app-bg-pct', `${backgroundTransparency}%`)
    if (backdropFilter) {
      root.classList.add('backdrop-blur-xl')
    } else {
      root.classList.remove('backdrop-blur-xl')
    }
    return () => {
      root.style.removeProperty('--app-bg-pct')
      root.classList.remove('backdrop-blur-xl')
    }
  }, [backgroundTransparency, backdropFilter])

  return <div className='relative w-full flex h-screen backdrop-blur-sm  overflow-hidden'>
    {!isEmpty && <AppSidebar />}
    {!isEmpty && sidebarMode === "floating" &&
      <div className='h-full' style={{ width: padding * 4 }}></div>
    }
    {isEmpty ? <WelcomeScreen /> : <Outlet />}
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
    <Overview />
  </div>
}


export const Route = createRootRoute({ component: RootLayout })
