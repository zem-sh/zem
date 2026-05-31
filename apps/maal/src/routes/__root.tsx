import { createRootRoute, Outlet } from '@tanstack/react-router'
import { AppSidebar } from '@/components/app-sidebar';
import { CommandPalette } from '@/components/command-palette';
import { SettingsDialog } from '@/components/settings-dialog';
import { useTilingStore } from '@/store/tiling-store';
import { useSidebar } from '@/components/ui/sidebar';
import { paneMeta } from '@maal/terminal-pane';
import { useEffect } from 'react';

const RootLayout = () => {
  const { padding, backgroundTransparency, backdropFilter, noiseAmount } = useTilingStore()
  const { sidebarMode } = useSidebar()

  // Track pane CWD changes from terminal OSC 7 PWD sequences
  useEffect(() => {
    const handler = (e: Event) => {
      const { paneId, cwd } = (e as CustomEvent).detail as { paneId: number; cwd: string }
      if (paneId != null && cwd) {
        paneMeta.set(paneId, { cwd })
      }
    }
    window.addEventListener('pane-cwd', handler)
    return () => window.removeEventListener('pane-cwd', handler)
  }, [])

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

  return <div className='relative w-full flex h-screen overflow-hidden'>
    <AppSidebar />
    {sidebarMode === "floating" &&
      <div className='h-full' style={{ width: padding * 4 }}></div>
    }
    <Outlet />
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
  </div>
}


export const Route = createRootRoute({ component: RootLayout })
