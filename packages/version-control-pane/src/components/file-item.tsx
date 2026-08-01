import { useState } from 'react'
import { Plus, Minus, X } from '@mynaui/icons-react'
import type { ChangedFile } from '../types'
import { Button } from './ui/button'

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

      <div className="flex items-center gap-2 shrink-0">
        {isStaged ? (
          <Button
            onClick={(e) => { e.stopPropagation(); onUnstage(file.path) }}
            variant={"outline"}
            size={"icon-sm"}
            title="Unstage"
          >
            <Minus className="size-3.5" />
          </Button>
        ) : (
          <Button
            onClick={(e) => { e.stopPropagation(); onStage(file.path) }}
            variant={"outline"}
            size={"icon-sm"}
            title="Stage"
          >
            <Plus className="size-3.5" />
          </Button>
        )}
        {file.status !== 'untracked' && (
          <Button
            onClick={(e) => { e.stopPropagation(); onDiscard(file.path) }}
            variant={"outline"}
            size={"icon-sm"}
            title="Discard changes"
          >
            <X className="size-3.5" />
          </Button>
        )}
      </div>
    </div>
  )
}
