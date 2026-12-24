import { useState } from 'react'
import { useLayoutStore } from '@/store/layout-store'
import { useSettingsStore } from '@/store/settings-store'
import { useZenModeStore } from '@/store/zen-mode-store'
import { LayoutHost } from '@/components/layout-host'
import { TabBar } from '@/components/tab-bar'
import { StatusBar } from '@/components/status-bar'
import { cn } from '@/lib/utils'
import { useSidebar } from '@/components/sidebar'

export function Index() {
  const sessions = useLayoutStore(s => s.sessions)
  const focusedWs = useLayoutStore(s => s.focusedWs)
  const tabBarMode = useSettingsStore(s => s.tabBarMode)
  const statusBarMode = useSettingsStore(s => s.statusBarMode)
  const zen = useZenModeStore(s => s.zen)
  const { isMobile, sidebarSide } = useSidebar()

  const session = sessions[focusedWs]
  const [hoveredTabBar, setHoveredTabBar] = useState(false)
  const [hoveredStatusBar, setHoveredStatusBar] = useState(false)

  return (
    <div
      className={cn(
        'flex min-w-0 flex-col border-border/70 h-full bg-secondary',
        // The docked sidebar owns the left edge and inset on desktop. On
        // mobile the sidebar is an overlay drawer, so content goes edge to edge.
        isMobile ? 'border-l-0' :
          sidebarSide === 'left' ? 'border-l pl-2.5' : 'border-r pl-2.5'
      )}
    >
      {session && !zen && (
        <TabBar
          sessionId={session.id}
          tabs={session.tabs}
          focusedTabId={session.focusedTabId}
          mode={tabBarMode}
          hovered={hoveredTabBar}
          onHoverChange={setHoveredTabBar}
        />
      )}
      <div className="flex-1 min-h-0 pt-2.5">
        <LayoutHost />
      </div>
      {session && !zen && (
        <StatusBar
          mode={statusBarMode}
          hovered={hoveredStatusBar}
          onHoverChange={setHoveredStatusBar}
        />
      )}
    </div>
  )
}
