import { useState } from 'react'
import { useLayoutStore } from '@/store/layout-store'
import { useSettingsStore } from '@/store/settings-store'
import { useZenModeStore } from '@/store/zen-mode-store'
import { LayoutHost } from '@/components/layout-host'
import { TabBar } from '@/components/tab-bar'
import { StatusBar } from '@/components/status-bar'
import { cn } from '@/lib/utils'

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

  const hasSession = sessionId != null
  const [hoveredTabBar, setHoveredTabBar] = useState(false)
  const [hoveredStatusBar, setHoveredStatusBar] = useState(false)

  return (
    <div
      data-workspace-area="conversation"
      className={cn(
        // The divider between the sidebar and the workspace belongs to the
        // sidebar (see Sidebar): a border on this element narrowed the content
        // box on that side, leaving the pane grid's outer gutter 1px off.
        // Mobile and floating sidebars are overlays, so content goes edge to
        // edge here.
        'flex min-w-0 flex-col h-full bg-background'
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
      <div data-chat-canvas className="flex-1 min-h-0 h-full">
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
