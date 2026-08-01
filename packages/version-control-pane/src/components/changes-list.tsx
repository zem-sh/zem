import type { GitStatus } from '../types'
import { FileItem } from './file-item'

interface ChangesListProps {
  status: GitStatus
  selectedFile: string | null
  onSelect: (path: string | null) => void
  onStage: (path: string) => void
  onUnstage: (path: string) => void
  onDiscard: (path: string) => void
  onShowDiff: (path: string) => void
}

export function ChangesList({
  status,
  selectedFile,
  onSelect,
  onStage,
  onUnstage,
  onDiscard,
  onShowDiff,
}: ChangesListProps) {
  const files = status.files || []
  const stagedFiles = files.filter((f) => f.staged)
  const unstagedFiles = files.filter((f) => !f.staged && f.status !== 'untracked')
  const untrackedFiles = files.filter((f) => f.status === 'untracked')

  const hasChanges = stagedFiles.length > 0 || unstagedFiles.length > 0 || untrackedFiles.length > 0

  const renderGroup = (label: string, group: typeof files) => {
    if (group.length === 0) return null
    return (
      <div>
        <div className="px-3 text-[10px] text-muted-foreground font-medium uppercase tracking-wide ">
          {label} ({group.length})
        </div>
        <div className='py-2'>
          {group.map((file) => (
            <FileItem
              key={file.path}
              file={file}
              selected={selectedFile === file.path}
              onSelect={onSelect}
              onStage={onStage}
              onUnstage={onUnstage}
              onDiscard={onDiscard}
              onShowDiff={onShowDiff}
            />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div>
      {renderGroup('Staged', stagedFiles)}
      {renderGroup('Changes', unstagedFiles)}
      {renderGroup('Untracked', untrackedFiles)}
      {!hasChanges && (
        <div className="flex items-center justify-center h-32 text-muted-foreground text-xs">
          No changes — working tree clean
        </div>
      )}
    </div>
  )
}
