import { useState } from 'react'
import { useLayoutStore } from '@/store/layout-store'
import { useSettingsStore } from '@/store/settings-store'
import { useZenModeStore } from '@/store/zen-mode-store'
import TilingLayout from '@/components/tiling'
import { TabBar } from '@/components/tab-bar'
import { StatusBar } from '@/components/status-bar'

export function Index() {
  const projects = useLayoutStore(s => s.projects)
  const focusedWs = useLayoutStore(s => s.focusedWs)
  const tabBarMode = useSettingsStore(s => s.tabBarMode)
  const statusBarMode = useSettingsStore(s => s.statusBarMode)
  const zen = useZenModeStore(s => s.zen)

  const project = projects[focusedWs]
  const [hoveredTabBar, setHoveredTabBar] = useState(false)
  const [hoveredStatusBar, setHoveredStatusBar] = useState(false)

  return (
    <div className="pl-2 flex border-l flex-col border-border h-full bg-secondary">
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
