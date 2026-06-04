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
    <div className="shrink-0 border-t border-border py-1.5 px-3 text-muted-foreground flex items-center gap-4">
      <span className="shrink-0 font-medium text-foreground/70">{selectMode ? 'SELECT' : 'NORMAL'}</span>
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
  )
}
