import { useTilingStore } from '@/store/tiling-store'
import { Button } from './ui/button'

interface StatusBarProps {
  mode: 'normal' | 'floating'
  hovered: boolean
  onHoverChange: (hovered: boolean) => void
}

function StatusBarContent({ onToggleMode, modeLabel }: {
  onToggleMode: () => void
  modeLabel: string
}) {
  const focusedWs = useTilingStore(s => s.focusedWs)
  const workspaces = useTilingStore(s => s.workspaces)
  const ws = workspaces[focusedWs]

  const activeTab = ws?.tabs.find(t => t.id === ws.focusedTabId) ?? ws?.tabs[0]
  const paneCount = activeTab?.panes.length ?? 0
  const columnCount = activeTab?.columns.length ?? 0

  return (
    <div className="flex bg-playground rounded-md mx-1 justify-between items-center gap-0.5 px-1 py-1 text-xs text-muted-foreground">
      <div className="flex items-center gap-3">
        <span>{ws?.name ?? '—'}</span>
        <span className="text-border">|</span>
        <span>{activeTab?.name ?? '—'}</span>
        <span className="text-border">|</span>
        <span>{columnCount} col{columnCount !== 1 ? 's' : ''}</span>
        <span>{paneCount} pane{paneCount !== 1 ? 's' : ''}</span>
      </div>
      <Button
        onClick={(e) => { e.stopPropagation(); onToggleMode() }}
        title={modeLabel}
        variant="ghost"
        size={"icon-sm"}
      >
        {modeLabel === 'Float status bar' ? '↗' : '↙'}
      </Button>
    </div>
  )
}

export function StatusBar({ mode, hovered, onHoverChange }: StatusBarProps) {
  const toggleStatusBarMode = useTilingStore(s => s.toggleStatusBarMode)

  if (mode === 'normal') {
    return (
      <StatusBarContent
        onToggleMode={toggleStatusBarMode}
        modeLabel="Float status bar"
      />
    )
  }

  return (
    <div
      className="absolute bottom-0 left-0 right-0 z-20"
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
    >
      <div
        className="transition-transform duration-200 ease-out"
        style={{ transform: hovered ? 'translateY(0)' : 'translateY(100%)' }}
      >
        <div
          className="h-12 w-full bg-linear-to-t from-playground to-transparent pointer-events-none"
        />
        <StatusBarContent
          onToggleMode={toggleStatusBarMode}
          modeLabel="Pin status bar"
        />
      </div>
    </div>
  )
}
