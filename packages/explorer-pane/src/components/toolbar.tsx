import { ChevronRight, Home, RefreshCw, ArrowUp, Unplug, Server, Cloud, Folder } from 'lucide-react'
import { cn } from '../utils'
import type { RemoteConnectionType } from '../types'

interface ToolbarProps {
  currentPath: string | null
  loading: boolean
  historyIndex: number
  historyLength: number
  canGoUp: boolean
  remoteType?: RemoteConnectionType
  remoteLabel?: string
  onBack: () => void
  onForward: () => void
  onUp: () => void
  onHome: () => void
  onRefresh: () => void
  onDisconnect?: () => void
  onOpenConnection?: () => void
}

export function Toolbar({
  currentPath,
  loading,
  historyIndex,
  historyLength,
  canGoUp,
  remoteType = 'local',
  remoteLabel,
  onBack,
  onForward,
  onUp,
  onHome,
  onRefresh,
  onDisconnect,
  onOpenConnection,
}: ToolbarProps) {
  const isRemote = remoteType !== 'local'

  return (
    <div className="flex items-center gap-1 p-2 border-b border-border shrink-0 min-w-0">
      <button
        onClick={onBack}
        disabled={historyIndex <= 0}
        className="p-1.5 rounded cursor-pointer shrink-0 bg-transparent border-none disabled:opacity-30"
        title="Back"
      >
        <ChevronRight className="w-4 h-4 rotate-180" />
      </button>
      <button
        onClick={onForward}
        disabled={historyIndex >= historyLength - 1}
        className="p-1.5 rounded cursor-pointer shrink-0 bg-transparent border-none disabled:opacity-30"
        title="Forward"
      >
        <ChevronRight className="w-4 h-4" />
      </button>
      <button
        onClick={onUp}
        disabled={!canGoUp}
        className="p-1.5 rounded cursor-pointer shrink-0 bg-transparent border-none disabled:opacity-30"
        title="Go up"
      >
        <ArrowUp className="w-4 h-4" />
      </button>
      <button
        onClick={onHome}
        className="p-1.5 rounded cursor-pointer shrink-0 bg-transparent border-none"
        title="Home"
      >
        <Home className="w-4 h-4" />
      </button>

      {isRemote && (
        <div className="flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium rounded bg-primary/10 text-primary border border-primary/20 shrink-0">
          {remoteType === 'sftp' ? (
            <Server className="w-3 h-3" />
          ) : (
            <Cloud className="w-3 h-3" />
          )}
          <span>{remoteLabel || remoteType.toUpperCase()}</span>
        </div>
      )}

      <div className="flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-xs py-1 px-2 bg-sidebar-accent/50 rounded border border-border ml-1">
        {currentPath || 'Loading...'}
      </div>

      <button
        onClick={onRefresh}
        className="p-1.5 rounded cursor-pointer shrink-0 bg-transparent border-none"
        title="Refresh"
      >
        <RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} />
      </button>

      {isRemote && onDisconnect && (
        <button
          onClick={onDisconnect}
          className="p-1.5 rounded cursor-pointer shrink-0 bg-transparent border-none text-muted-foreground hover:text-red-400"
          title="Disconnect"
        >
          <Unplug className="w-4 h-4" />
        </button>
      )}

      {onOpenConnection && (
        <button
          onClick={onOpenConnection}
          className="p-1.5 rounded cursor-pointer shrink-0 bg-transparent border-none text-muted-foreground hover:text-foreground"
          title="Open Connection (Cmd+E)"
        >
          {isRemote ? (
            <Unplug className="w-4 h-4" />
          ) : (
            <Folder className="w-4 h-4" />
          )}
        </button>
      )}
    </div>
  )
}
