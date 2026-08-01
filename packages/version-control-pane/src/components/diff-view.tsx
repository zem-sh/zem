import { X } from '@mynaui/icons-react'
import type { DiffInfo } from '../types'

interface DiffViewProps {
  diff: DiffInfo | null
  onClose: () => void
}

export function DiffView({ diff, onClose }: DiffViewProps) {
  if (!diff) return null

  const lines = diff.lines || []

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
        {lines.map((line, index) => {
          let className = 'px-2 py-0.5 whitespace-pre'
          let prefix = ' '
          if (line.type === 'header') {
            className = 'bg-muted/40 px-2 py-0.5 text-muted-foreground'
          } else if (line.type === 'added') {
            className += ' bg-green-500/10 text-green-400'
            prefix = '+'
          } else if (line.type === 'removed') {
            className += ' bg-red-500/10 text-red-400'
            prefix = '-'
          }
          return (
            <div key={index} className={className}>
              {prefix}{line.content}
            </div>
          )
        })}
      </div>
    </div>
  )
}
