import { useState } from 'react'
import { useLayoutStore } from '@/store/layout-store'
import { useSettingsStore } from '@/store/settings-store'
import { useZenModeStore } from '@/store/zen-mode-store'
import { LayoutHost } from '@/components/layout-host'
import { TabBar } from '@/components/tab-bar'
import { StatusBar } from '@/components/status-bar'
import { cn } from '@/lib/utils'
import { useSidebar } from '@/components/sidebar'

const EMPTY_TABS: never[] = []

export function Index() {
  // Select the fields the shell renders, not the whole layout tree: unrelated
  // session/tab mutations must not re-render the frame around the grid.
  const sessionId = useLayoutStore(s => s.sessions[s.focusedWs]?.id ?? null)
  const focusedTabId = useLayoutStore(s => s.sessions[s.focusedWs]?.focusedTabId ?? null)
  const tabs = useLayoutStore(s => s.sessions[s.focusedWs]?.tabs ?? EMPTY_TABS)
  const tabBarMode = useSettingsStore(s => s.tabBarMode)
  const statusBarMode = useSettingsStore(s => s.statusBarMode)
  const zen = useZenModeStore(s => s.zen)
  const { isMobile, sidebarSide } = useSidebar()

  const hasSession = sessionId != null
  const [hoveredTabBar, setHoveredTabBar] = useState(false)
  const [hoveredStatusBar, setHoveredStatusBar] = useState(false)

  return (
    <div
      data-workspace-area="conversation"
      className={cn(
        'flex min-w-0 flex-col border-border/70 h-full bg-background',
        // The docked sidebar owns the left edge and inset on desktop. On
        // mobile the sidebar is an overlay drawer, so content goes edge to edge.
        isMobile ? 'border-l-0' :
          sidebarSide === 'left' ? 'border-l pl-2.5' : 'border-r pl-2.5'
      )}
    >
      {hasSession && !zen && (
        <TabBar
          sessionId={sessionId}
          tabs={tabs}
          focusedTabId={focusedTabId}
          mode={tabBarMode}
          hovered={hoveredTabBar}
          onHoverChange={setHoveredTabBar}
        />
      )}
      <div data-chat-canvas className="flex-1 min-h-0 pt-2.5 h-full">
        <LayoutHost />
      </div>
      {hasSession && !zen && (
        <StatusBar
          mode={statusBarMode}
          hovered={hoveredStatusBar}
          onHoverChange={setHoveredStatusBar}
        />
      )}
    </div>
  )
}
