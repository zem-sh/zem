import { createRootRoute, Outlet } from '@tanstack/react-router'
import { AppSidebar } from '@/components/app-sidebar';
import { CommandPalette } from '@/components/command-palette';
import { SettingsDialog } from '@/components/settings-dialog';
import { useTilingStore } from '@/store/tiling-store';
import { useSidebar } from '@/components/ui/sidebar';

const RootLayout = () => {
  const { padding } = useTilingStore()
  const { sidebarMode } = useSidebar()
  return <div className='relative w-full flex h-screen'>
    <AppSidebar />
    {sidebarMode === "floating" &&
      <div className='h-full' style={{ width: padding * 4 }}></div>
    }
    <Outlet />
    <CommandPalette />
    <SettingsDialog />
  </div>
}


export const Route = createRootRoute({ component: RootLayout })
