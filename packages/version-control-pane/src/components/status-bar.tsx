import { cn } from '../utils'

interface StatusBarProps {
  stagedCount: number
  unstagedCount: number
  untrackedCount: number
  deletedCount: number
  loading: boolean
}

export function StatusBar({
  stagedCount,
  unstagedCount,
  untrackedCount,
  deletedCount,
  loading,
}: StatusBarProps) {
  const totalChanges = stagedCount + unstagedCount + untrackedCount + deletedCount

  return (
    <div className="shrink-0 p-2 font-medium text-muted-foreground flex items-center gap-2 border-t border-border">
      <span className="shrink-0 px-2 py-1 text-foreground/70 rounded-xl border border-border dark:bg-input/20">
        {loading ? 'SYNC' : 'GIT'}
      </span>
      <div className="flex items-center gap-2 shrink-0 px-2 py-1 text-foreground/70 rounded-xl border border-border dark:bg-input/20">
        {stagedCount > 0 && (
          <span className={cn('shrink-0')}>
            <span className="text-green-400">{stagedCount}</span> staged
          </span>
        )}
        {unstagedCount > 0 && (
          <span className={cn('shrink-0')}>
            <span className="text-yellow-400">{unstagedCount}</span> modified
          </span>
        )}
        {deletedCount > 0 && (
          <span className={cn('shrink-0')}>
            <span className="text-red-400">{deletedCount}</span> deleted
          </span>
        )}
        {untrackedCount > 0 && (
          <span className={cn('shrink-0')}>
            <span className="text-blue-400">{untrackedCount}</span> untracked
          </span>
        )}
      </div>
      {!loading && totalChanges > 0 && (
        <span className="shrink-0 px-2 py-1 text-foreground/70 rounded-xl border border-border dark:bg-input/20">
          {totalChanges} file{totalChanges !== 1 ? 's' : ''}
        </span>
      )}
    </div>
  )
}
