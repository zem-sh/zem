import { createRootRoute, Outlet } from '@tanstack/react-router'
import { AppSidebar } from '@/components/app-sidebar';

const RootLayout = () => (
  <div className='relative w-full flex p-2 pr-0 gap-2 h-screen'>
    <AppSidebar />
    <Outlet />
  </div>
)


export const Route = createRootRoute({ component: RootLayout })
