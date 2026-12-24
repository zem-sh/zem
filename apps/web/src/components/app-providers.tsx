import { type ReactNode, useEffect } from 'react'
import { MotionConfig } from 'motion/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ThemeProvider } from './theme-provider'
import { PaneProvider } from '@zem-sh/pane'
import { useLayoutStore } from '@/store/layout-store'
import { SessionsProvider } from './sessions-provider'
import { ToastProvider } from './toast-provider'
import { useEventsWatcher, setQueryClient, SessionsTreeStateProvider } from '@/lib/queries'
import { useConnectionStore } from '@/store/connection-store'
import { useDesktopStore } from '@/store/desktop-store'
import { isTauri } from '@/lib/platform'
import { useClientFocus } from '@/lib/client-focus'
import { TooltipProvider } from '@zem-sh/ui'
import { SidebarProvider } from '@/components/sidebar'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 10_000,
    },
  },
})

setQueryClient(queryClient)

function PaneProviderWrapper({ children }: { children: ReactNode }) {
  const focusPaneById = useLayoutStore(s => s.focusPaneById)
  return <PaneProvider focusPaneById={focusPaneById}>{children}</PaneProvider>
}

function EventsWatcher() {
  useClientFocus()
  useEventsWatcher()
  // One events socket per additional connected server (the focused server's
  // watcher above runs with no explicit id and drives global UI state).
  const connectedServerIds = useConnectionStore(s => s.connectedServerIds)
  const activeServerId = useConnectionStore(s => s.activeServerId)
  const refreshDesktop = useDesktopStore(s => s.refresh)
  useEffect(() => {
    if (isTauri()) void refreshDesktop()
  }, [refreshDesktop])
  return (
    <>
      {connectedServerIds.filter(id => id !== activeServerId).map(id => (
        <BackgroundEventsWatcher key={id} serverId={id} />
      ))}
    </>
  )
}

/** Per-server events socket for a non-focused connected server. */
function BackgroundEventsWatcher({ serverId }: { serverId: string }) {
  useEventsWatcher(serverId)
  return null
}

interface AppProvidersProps {
  children: ReactNode
}

/**
 * Composes all application-level providers into a single wrapper.
 * Keeps the provider tree declarative and easy to reorder.
 */
export function AppProviders({ children }: AppProvidersProps) {
  return (
    <MotionConfig reducedMotion="user">
      <QueryClientProvider client={queryClient}>
        <EventsWatcher />
        <ThemeProvider>
          <TooltipProvider>
            <ToastProvider>
              <SidebarProvider>
                <PaneProviderWrapper>
                  <SessionsTreeStateProvider>
                    <SessionsProvider>
                      {children}
                    </SessionsProvider>
                  </SessionsTreeStateProvider>
                </PaneProviderWrapper>
              </SidebarProvider>
            </ToastProvider>
          </TooltipProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </MotionConfig>
  )
}
