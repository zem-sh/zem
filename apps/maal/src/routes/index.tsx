import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useTilingStore } from '@/store/tiling-store'
import TilingLayout from '@/components/tiling'
import { TabBar } from '@/components/tab-bar'
import { StatusBar } from '@/components/status-bar'

export const Route = createFileRoute('/')({
  component: Index,
})

function Index() {
  const workspaces = useTilingStore(s => s.workspaces)
  const focusedWs = useTilingStore(s => s.focusedWs)
  const tabBarMode = useTilingStore(s => s.tabBarMode)
  const statusBarMode = useTilingStore(s => s.statusBarMode)

  const ws = workspaces[focusedWs]
  const [hoveredTabBar, setHoveredTabBar] = useState(false)
  const [hoveredStatusBar, setHoveredStatusBar] = useState(false)

  return (
    <div className="flex py-2 border-x border-border pl-2 flex-col h-full">
      {ws && (
        <TabBar
          workspaceId={ws.id}
          tabs={ws.tabs}
          focusedTabId={ws.focusedTabId}
          mode={tabBarMode}
          hovered={hoveredTabBar}
          onHoverChange={setHoveredTabBar}
        />
      )}
      <div className="flex-1  min-h-0">
        <TilingLayout />
      </div>
      <StatusBar
        mode={statusBarMode}
        hovered={hoveredStatusBar}
        onHoverChange={setHoveredStatusBar}
      />
    </div>
  )
}
