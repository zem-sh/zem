export function ColumnResizeHandle({
  leftPct,
  wsIdx,
  columnId,
  startWidth,
  onResizeStart,
}: {
  leftPct: number
  wsIdx: number
  columnId: string
  startWidth: number
  onResizeStart: (e: React.MouseEvent, wsIdx: number, columnId: string, startWidth: number) => void
}) {
  return (
    <div
      className="absolute top-2 bottom-4 w-2 cursor-col-resize z-20 hover:bg-white/5 transition-colors rounded"
      style={{ left: `calc(${leftPct}% - 8px)` }}
      onMouseDown={e => {
        e.preventDefault()
        onResizeStart(e, wsIdx, columnId, startWidth)
      }}
    />
  )
}
