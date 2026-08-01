import { X } from '@mynaui/icons-react'
import type { DiffInfo } from '../types'

interface DiffViewProps {
  diff: DiffInfo | null
  onClose: () => void
}

export function DiffView({ diff, onClose }: DiffViewProps) {
  if (!diff) return null

  return (
    <div className=" bg-muted/20">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-border">
        <span className="text-xs font-medium truncate">{diff.filePath}</span>
        <button
          onClick={onClose}
          className="p-0.5 rounded hover:bg-accent transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="max-h-48 overflow-auto font-mono text-[10px] leading-relaxed">
        {diff.hunks.map((hunk, hunkIndex) => (
          <div key={hunkIndex}>
            <div className="bg-muted/40 px-2 py-0.5 text-muted-foreground">
              @@ -{hunk.oldStart},{hunk.oldCount} +{hunk.newStart},{hunk.newCount} @@
            </div>
            {hunk.lines.map((line, lineIndex) => {
              let className = 'px-2 py-0.5 whitespace-pre'
              if (line.type === 'addition') {
                className += ' bg-green-500/10 text-green-400'
              } else if (line.type === 'deletion') {
                className += ' bg-red-500/10 text-red-400'
              }
              const prefix = line.type === 'addition' ? '+' : line.type === 'deletion' ? '-' : ' '
              return (
                <div key={lineIndex} className={className}>
                  {prefix}{line.content}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
