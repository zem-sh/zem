interface StatusBarProps {
  selectMode: boolean
  showHidden: boolean
  notif: string | null
  selectedCount: number
  fileCount: number
  folderCount: number
}

export function StatusBar({
  selectMode,
  showHidden,
  notif,
  selectedCount,
  fileCount,
  folderCount,
}: StatusBarProps) {
  return (
    <div className="shrink-0 p-2 font-medium  text-muted-foreground flex items-center gap-2">
      <span className="shrink-0 p-2  text-foreground/70 rounded-xl border border-border hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:bg-input/20">{selectMode ? 'SELECT' : 'NORMAL'}</span>
      <div className="gap-2 flex items-center shrink-0 p-2 text-foreground/70 rounded-xl border border-border hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:bg-input/20">
        {showHidden && <span className="shrink-0 text-foreground/50">.</span>}
        {notif ? (
          <span className="shrink-0 text-foreground">{notif}</span>
        ) : selectedCount > 0 ? (
          <span className="shrink-0">{selectedCount} selected</span>
        ) : (
          <>
            <span className="shrink-0">{fileCount} files</span>
            <span className="shrink-0">{folderCount} folders</span>
          </>
        )}
      </div>
    </div>
  )
}
