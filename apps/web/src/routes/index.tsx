import { useState } from 'react'
import { useLayoutStore } from '@/store/layout-store'
import { useSettingsStore } from '@/store/settings-store'
import TilingLayout from '@/components/tiling'
import { TabBar } from '@/components/tab-bar'
import { StatusBar } from '@/components/status-bar'

export function Index() {
  const workspaces = useLayoutStore(s => s.workspaces)
  const focusedWs = useLayoutStore(s => s.focusedWs)
  const tabBarMode = useSettingsStore(s => s.tabBarMode)
  const statusBarMode = useSettingsStore(s => s.statusBarMode)

  const layoutBackground = useSettingsStore(s => s.layoutBackground)

  const ws = workspaces[focusedWs]
  const [hoveredTabBar, setHoveredTabBar] = useState(false)
  const [hoveredStatusBar, setHoveredStatusBar] = useState(false)

  const backgroundStyle = layoutBackground ? { backgroundColor: layoutBackground } : { backgroundColor: 'var(--playground)' }

  return (
    <div className="pl-2 flex border-l flex-col border-border  h-full" style={backgroundStyle}>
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
      <div className="flex-1 min-h-0" >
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
