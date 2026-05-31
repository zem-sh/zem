import { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'
import { RouterProvider, createRouter } from '@tanstack/react-router'
import './index.css'

// Import the generated route tree
import { routeTree } from './routeTree.gen'
import { ThemeProvider } from './components/theme-provider'
import { TooltipProvider } from './components/ui/tooltip'
import { SidebarProvider } from './components/ui/sidebar'
import { PaneProvider } from '@maal/pane'
import { useTilingStore } from './store/tiling-store'
import { registerTerminalPane } from '@maal/terminal-pane'
import { registerExplorerPane } from '@maal/explorer-pane'

registerTerminalPane()
registerExplorerPane()

function PaneProviderWrapper({ children }: { children: React.ReactNode }) {
  const focusPaneById = useTilingStore(s => s.focusPaneById)
  return <PaneProvider focusPaneById={focusPaneById}>{children}</PaneProvider>
}

// Create a new router instance
const router = createRouter({ routeTree })

// Register the router instance for type safety
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

// Render the app
const rootElement = document.getElementById('root')!
if (!rootElement.innerHTML) {
  const root = ReactDOM.createRoot(rootElement)
  root.render(
    <StrictMode>

      <ThemeProvider defaultTheme="dark" storageKey="ui-theme">
        <TooltipProvider>

          <SidebarProvider>
            <PaneProviderWrapper>
              <RouterProvider router={router} />
            </PaneProviderWrapper>
          </SidebarProvider>
        </TooltipProvider>
      </ThemeProvider>
    </StrictMode>,
  )
}
