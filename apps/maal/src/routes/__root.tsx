import { createRootRoute, Outlet } from '@tanstack/react-router'
import { AppSidebar } from '@/components/app-sidebar';
import { CommandPalette } from '@/components/command-palette';

const RootLayout = () => (
  <div className='relative w-full flex h-screen'>
    <AppSidebar />
    <Outlet />
    <CommandPalette />
  </div>
)


export const Route = createRootRoute({ component: RootLayout })
