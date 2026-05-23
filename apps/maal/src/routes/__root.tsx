import { createRootRoute, Outlet } from '@tanstack/react-router'
import { AppSidebar } from '@/components/app-sidebar';

const RootLayout = () => (
  <div className='relative w-full flex h-screen'>
    <AppSidebar />
    <Outlet />
  </div>
)


export const Route = createRootRoute({ component: RootLayout })
