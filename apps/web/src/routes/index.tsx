import { useState } from 'react'
import { useLayoutStore } from '@/store/layout-store'
import { useSettingsStore } from '@/store/settings-store'
import { useZenModeStore } from '@/store/zen-mode-store'
import TilingLayout from '@/components/tiling'
import { TabBar } from '@/components/tab-bar'
import { StatusBar } from '@/components/status-bar'
import { useSidebar } from '@/components/ui/sidebar'
import { cn } from '@/lib/utils'

export function Index() {
  const projects = useLayoutStore(s => s.projects)
  const focusedWs = useLayoutStore(s => s.focusedWs)
  const tabBarMode = useSettingsStore(s => s.tabBarMode)
  const statusBarMode = useSettingsStore(s => s.statusBarMode)
  const zen = useZenModeStore(s => s.zen)
  const { isMobile } = useSidebar()

  const project = projects[focusedWs]
  const [hoveredTabBar, setHoveredTabBar] = useState(false)
  const [hoveredStatusBar, setHoveredStatusBar] = useState(false)

  return (
    <div
      className={cn(
        'flex min-w-0 flex-col h-full bg-secondary',
        // The docked sidebar owns the left edge and inset on desktop. On
        // mobile the sidebar is an overlay drawer, so content goes edge to edge.
        isMobile ? 'border-l-0' : 'pl-2 border-l border-border',
      )}
    >
      {project && !zen && (
        <TabBar
          projectId={project.id}
          tabs={project.tabs}
          focusedTabId={project.focusedTabId}
          mode={tabBarMode}
          hovered={hoveredTabBar}
          onHoverChange={setHoveredTabBar}
        />
      )}
      <div className="flex-1 min-h-0 mt-2">
        <TilingLayout />
      </div>
      {project && !zen && (
        <StatusBar
          mode={statusBarMode}
          hovered={hoveredStatusBar}
          onHoverChange={setHoveredStatusBar}
        />
      )}
    </div>
  )
}
