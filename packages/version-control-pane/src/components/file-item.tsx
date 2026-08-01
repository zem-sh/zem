import { useState } from 'react'
import { Plus, Minus, X } from '@mynaui/icons-react'
import type { ChangedFile } from '../types'

interface FileItemProps {
  file: ChangedFile
  selected: boolean
  onSelect: (path: string) => void
  onStage: (path: string) => void
  onUnstage: (path: string) => void
  onDiscard: (path: string) => void
  onShowDiff: (path: string) => void
}

const statusColors: Record<string, string> = {
  modified: 'text-yellow-400',
  staged: 'text-green-400',
  untracked: 'text-blue-400',
  deleted: 'text-red-400',
  renamed: 'text-purple-400',
  conflict: 'text-orange-400',
}

const statusLabels: Record<string, string> = {
  modified: 'M',
  staged: 'A',
  untracked: '?',
  deleted: 'D',
  renamed: 'R',
  conflict: 'C',
}

export function FileItem({
  file,
  selected,
  onSelect,
  onStage,
  onUnstage,
  onDiscard,
  onShowDiff,
}: FileItemProps) {
  const [isHovered, setIsHovered] = useState(false)

  const handleClick = () => {
    onSelect(file.path)
    onShowDiff(file.path)
  }

  const isStaged = file.staged
  const color = statusColors[file.status] || 'text-muted-foreground'
  const label = statusLabels[file.status] || '?'

  return (
    <div
      className={`flex items-center gap-2 px-3 py-1 cursor-pointer transition-colors ${selected ? 'bg-accent/50' : isHovered ? 'bg-accent/30' : ''
        }`}
      onClick={handleClick}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <span className={`font-mono text-[10px] w-4 flex-shrink-0 ${color}`}>
        {label}
      </span>

      <span className="text-xs truncate flex-1">
        {file.path}
      </span>

      {(file.additions !== undefined || file.deletions !== undefined) && (
        <span className="text-[10px] text-muted-foreground flex-shrink-0">
          {file.additions !== undefined && file.additions > 0 && (
            <span className="text-green-500">+{file.additions}</span>
          )}
          {file.deletions !== undefined && file.deletions > 0 && (
            <span className="text-red-500">-{file.deletions}</span>
          )}
        </span>
      )}

      <div className="flex items-center gap-0.5 flex-shrink-0">
        {isStaged ? (
          <button
            onClick={(e) => { e.stopPropagation(); onUnstage(file.path) }}
            className="p-0.5 rounded hover:bg-accent transition-colors text-muted-foreground hover:text-foreground"
            title="Unstage"
          >
            <Minus className="w-3 h-3" />
          </button>
        ) : (
          <button
            onClick={(e) => { e.stopPropagation(); onStage(file.path) }}
            className="p-0.5 rounded hover:bg-accent transition-colors text-muted-foreground hover:text-foreground"
            title="Stage"
          >
            <Plus className="w-3 h-3" />
          </button>
        )}
        {file.status !== 'untracked' && (
          <button
            onClick={(e) => { e.stopPropagation(); onDiscard(file.path) }}
            className="p-0.5 rounded hover:bg-accent transition-colors text-muted-foreground hover:text-red-400"
            title="Discard changes"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>
    </div>
  )
}
