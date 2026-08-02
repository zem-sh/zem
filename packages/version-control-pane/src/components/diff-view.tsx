import { X, Maximize, Minimize, Copy, ChevronRight } from '@mynaui/icons-react'
import { PatchDiff } from '@pierre/diffs/react'
import { useState, useCallback } from 'react'
import type { DiffInfo, ChangedFile } from '../types'
import { DiffPage } from './diff/diff-page'

interface DiffViewProps {
  diff: DiffInfo | null
  file?: ChangedFile | null
  onClose: () => void
  onStage?: (path: string) => void
  onUnstage?: (path: string) => void
  onDiscard?: (path: string) => void
}

export function DiffView({ diff, file, onClose, onStage, onUnstage, onDiscard }: DiffViewProps) {
  const [isExpanded, setIsExpanded] = useState(false)

  const handleCopyDiff = useCallback(async () => {
    if (diff?.rawPatch) {
      await navigator.clipboard.writeText(diff.rawPatch)
    }
  }, [diff?.rawPatch])

  if (!diff) return null

  // Full-page immersive view
  if (isExpanded) {
    return (
      <DiffPage
        diff={diff}
        file={file}
        onClose={() => {
          setIsExpanded(false)
          onClose()
        }}
        onBack={() => setIsExpanded(false)}
        onStage={onStage}
        onUnstage={onUnstage}
        onDiscard={onDiscard}
      />
    )
  }

  return (
    <div className="bg-muted/20 border-t border-border">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-border bg-muted/30">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-medium truncate">{diff.filePath}</span>
          {diff.additions !== undefined && diff.deletions !== undefined && (
            <span className="text-[10px] flex items-center gap-1">
              <span className="text-green-500">+{diff.additions}</span>
              <span className="text-red-500">-{diff.deletions}</span>
            </span>
          )}
          {file && (
            <span className={`text-[10px] px-1 py-0.5 rounded ${file.staged ? 'bg-green-500/20 text-green-400' : 'bg-blue-500/20 text-blue-400'}`}>
              {file.staged ? 'Staged' : 'Unstaged'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          {onStage && onUnstage && onDiscard && file && (
            <>
              {file.staged ? (
                <button
                  onClick={() => onUnstage(file.path)}
                  className="p-0.5 rounded hover:bg-accent transition-colors"
                  title="Unstage"
                >
                  <Minimize className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  onClick={() => onStage(file.path)}
                  className="p-0.5 rounded hover:bg-accent transition-colors"
                  title="Stage"
                >
                  <Maximize className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          )}
          <button
            onClick={handleCopyDiff}
            className="p-0.5 rounded hover:bg-accent transition-colors"
            title="Copy diff"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setIsExpanded(true)}
            className="p-0.5 rounded hover:bg-accent transition-colors"
            title="Open full page"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onClose}
            className="p-0.5 rounded hover:bg-accent transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      <div className="overflow-auto max-h-96">
        {diff.rawPatch ? (
          <PatchDiff
            patch={diff.rawPatch}
            disableWorkerPool
            options={{
              collapsed: false,
            }}
          />
        ) : (
          <div className="p-3 text-[10px] text-muted-foreground font-mono whitespace-pre overflow-x-auto">
            {(diff.lines || [])
              .map((line) => {
                const prefix =
                  line.type === 'added' ? '+' :
                  line.type === 'removed' ? '-' : line.type === 'header' ? '' : ' '
                return `${prefix}${line.content}`
              })
              .join('\n')}
          </div>
        )}
      </div>
    </div>
  )
}
