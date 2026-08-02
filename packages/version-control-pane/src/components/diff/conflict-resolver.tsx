import { useState } from 'react'
import { X, Check } from '@mynaui/icons-react'
import { UnresolvedFile } from '@pierre/diffs/react'
import type { MergeConflictResolution } from '@pierre/diffs/react'

interface ConflictResolverProps {
  filePath: string
  content: string
  onResolve: (content: string) => void | Promise<void>
  onResolved: () => void
  onClose?: () => void
}

const RESOLUTIONS: Array<{ value: MergeConflictResolution; label: string }> = [
  { value: 'current', label: 'Accept current' },
  { value: 'incoming', label: 'Accept incoming' },
  { value: 'both', label: 'Accept both' },
]

export function ConflictResolver({
  filePath,
  content,
  onResolve,
  onResolved,
  onClose,
}: ConflictResolverProps) {
  const [fileContent, setFileContent] = useState(content)
  const [resolved, setResolved] = useState(false)

  if (resolved) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 p-8 text-center">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-green-500/15 text-green-500">
          <Check className="h-5 w-5" />
        </span>
        <p className="text-xs font-medium">All conflicts resolved</p>
        <p className="max-w-full truncate text-[10px] text-muted-foreground">{filePath}</p>
        <button
          onClick={onResolved}
          className="mt-2 rounded bg-primary px-3 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90"
        >
          Done
        </button>
      </div>
    )
  }

  return (
    <UnresolvedFile
      key={fileContent}
      file={{ name: filePath, contents: fileContent }}
      disableWorkerPool
      renderMergeConflictUtility={(action, getInstance) => {
        const handleResolve = async (resolution: MergeConflictResolution) => {
          const instance = getInstance()
          if (!instance) return
          const result = instance.resolveConflict(action.conflictIndex, resolution)
          if (!result?.file?.contents) return

          const next = result.file.contents
          await onResolve(next)
          setFileContent(next)
          if (result.actions?.length === 0) {
            setResolved(true)
          }
        }

        return (
          <div className="flex items-center gap-1 rounded border border-border bg-background/90 px-1.5 py-1 shadow-sm">
            <span className="mr-1 text-[10px] font-medium text-muted-foreground">Resolve</span>
            {RESOLUTIONS.map(({ value, label }) => (
              <button
                key={value}
                onClick={() => handleResolve(value)}
                className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium hover:bg-accent transition-colors"
              >
                {label}
              </button>
            ))}
            {onClose && (
              <button
                onClick={onClose}
                className="ml-1 p-0.5 rounded text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
                title="Close conflict resolver"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )
      }}
    />
  )
}
