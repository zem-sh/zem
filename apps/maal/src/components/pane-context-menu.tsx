import { useEffect, useRef, useState } from 'react'
import { useTilingStore, getActivePanes, getActiveColumns } from '@/store/tiling-store'
import { paneRegistry } from '@maal/pane'
import { paneApi } from '@/lib/api'
import { invalidateQueries, createPane, deletePane } from '@/lib/queries'
import { cn } from '@/lib/utils'

type MenuItem = {
  label: string
  shortcut?: string
  disabled?: boolean
  danger?: boolean
  action?: () => void
  submenu?: { label: string; shortcut?: string; action: () => void }[]
}

interface PaneContextMenuProps {
  open: boolean
  x: number
  y: number
  wsIdx: number
  columnId: string
  rowIdx: number
  paneId: number
  paneKind: string
  targetPath?: string
  onClose: () => void
}

function Submenu({
  items,
  parentRef,
  onClose,
}: {
  items: ({ label: string; shortcut?: string; action: () => void } | 'separator')[]
  parentRef: React.RefObject<HTMLDivElement | null>
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    const parent = parentRef.current
    if (!el || !parent) return
    const pr = parent.getBoundingClientRect()
    const sr = el.getBoundingClientRect()
    let left = pr.right + 4
    let top = pr.top
    if (left + sr.width > window.innerWidth) left = pr.left - sr.width - 4
    if (top + sr.height > window.innerHeight) top = window.innerHeight - sr.height
    el.style.left = `${left}px`
    el.style.top = `${top}px`
  }, [parentRef])

  return (
    <div
      ref={ref}
      className="fixed z-50 min-w-40 py-1 rounded-lg bg-popover text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none"
    >
      {items.map((item, i) =>
        item === 'separator' ? (
          <div key={`sep-${i}`} className="my-1 mx-1 h-px bg-border" />
        ) : (
          <button
            key={item.label}
            className={cn(
              'flex w-full items-center gap-2 px-2 py-1 text-sm text-left outline-none',
              'hover:bg-accent hover:text-accent-foreground',
            )}
            onClick={() => { item.action?.(); onClose() }}
          >
            <span className="flex-1">{item.label}</span>
            {item.shortcut && (
              <span className="text-xs text-muted-foreground">{item.shortcut}</span>
            )}
          </button>
        ),
      )}
    </div>
  )
}

export function PaneContextMenu({
  open,
  x,
  y,
  wsIdx,
  columnId,
  rowIdx,
  paneId,
  paneKind,
  targetPath,
  onClose,
}: PaneContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [submenuIndex, setSubmenuIndex] = useState<number | null>(null)

  useEffect(() => {
    if (!open) return
    setSubmenuIndex(null)
    const el = ref.current
    if (!el) return

    const onPointerDown = (e: PointerEvent) => {
      if (!el.contains(e.target as Node)) onClose()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setSubmenuIndex(null); onClose() }
    }

    const id = setTimeout(() => {
      window.addEventListener('pointerdown', onPointerDown)
      window.addEventListener('keydown', onKeyDown)
    }, 0)

    return () => {
      clearTimeout(id)
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose])

  useEffect(() => {
    if (!open) return
    ref.current?.focus()
  }, [open])

  if (!open) return null

  const s = useTilingStore.getState()
  const ws = s.workspaces[wsIdx]
  const colPanes = ws ? getActivePanes(ws).filter(p => p.columnId === columnId) : []
  const totalPanesInColumn = colPanes.length
  const totalColumns = ws ? getActiveColumns(ws).length : 1

  const run = (fn: () => void) => {
    fn()
    onClose()
  }

  const allPanes = paneRegistry.getAll()

  const newItems = allPanes.map(p => ({
    label: p.title,
    action: () => {
      const colCount = ws ? getActiveColumns(ws).length : 0
      const newColId = Math.random().toString(36).slice(2, 10)
      const tabId = ws?.focusedTabId ?? ws?.tabs[0]?.id
      if (!tabId) return
      createPane({
        tab_id: tabId,
        kind: p.kind,
        name: "",
        width: 0.5,
        height: 1,
        position: colCount,
        column_idx: colCount,
        row_idx: 0,
      }).then(created => {
        useTilingStore.getState().focusNewPane(ws!.id, newColId, 0, created.id)
      }).catch(() => {})
    },
  }))

  const splitDownItems = allPanes.map(p => ({
    label: p.title,
    action: () => {
      const paneCount = totalPanesInColumn
      const colIdx = ws ? getActiveColumns(ws).findIndex(c => c.id === columnId) : 0
      const tabId = ws?.focusedTabId ?? ws?.tabs[0]?.id
      if (!tabId) return
      createPane({
        tab_id: tabId,
        kind: p.kind,
        name: "",
        width: 1,
        height: 1,
        position: paneCount,
        column_idx: colIdx,
        row_idx: paneCount,
      }).then(created => {
        useTilingStore.getState().focusNewPane(ws!.id, columnId, paneCount, created.id)
      }).catch(() => {})
    },
  }))

  const paneDescriptor = paneRegistry.get(paneKind)
  const paneActions = paneDescriptor?.contextMenuActions?.(paneId, targetPath) ?? []

  const items: (MenuItem | 'separator')[] = [
    ...(paneActions.length > 0
      ? [
        ...paneActions.map(a => ({
          label: a.label,
          shortcut: a.shortcut,
          action: a.action,
        })),
        'separator' as const,
      ]
      : []),
    {
      label: 'Rename',
      shortcut: '\u2318I',
      action: () => {
        const currentName = ws ? getActivePanes(ws).find(p => p.id === paneId)?.title ?? '' : ''
        const newName = window.prompt('Rename pane:', currentName)
        if (newName !== null && newName !== currentName) {
          paneApi.update(paneId, { name: newName }).then(() => {
            invalidateQueries({ queryKey: ['panes'] })
          }).catch(console.error)
        }
      },
    },
    { label: 'New Pane', submenu: newItems },
    { label: 'Split Down', submenu: splitDownItems },
    {
      label: 'Close Pane',
      shortcut: '\u2318W',
      danger: true,
      action: () => deletePane(paneId).catch(() => {}),
    },
    'separator',
    {
      label: 'Move Up',
      shortcut: '\u21E7K',
      disabled: rowIdx === 0,
      action: () => s.movePaneUp(wsIdx, paneId),
    },
    {
      label: 'Move Down',
      shortcut: '\u21E7J',
      disabled: rowIdx === totalPanesInColumn - 1,
      action: () => s.movePaneDown(wsIdx, paneId),
    },
    {
      label: 'Move Left',
      shortcut: '\u21E7H',
      disabled: ws ? getActiveColumns(ws).findIndex(c => c.id === columnId) === 0 : true,
      action: () => s.movePaneLeft(wsIdx, paneId),
    },
    {
      label: 'Move Right',
      shortcut: '\u21E7L',
      disabled: ws ? getActiveColumns(ws).findIndex(c => c.id === columnId) === totalColumns - 1 : true,
      action: () => s.movePaneRight(wsIdx, paneId),
    },
  ]

  return (
    <div
      ref={ref}
      tabIndex={-1}
      className="fixed z-50 min-w-44 py-1 rounded-lg bg-popover text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none"
      style={{ left: x, top: y }}
      onMouseLeave={() => setSubmenuIndex(null)}
    >
      {items.map((item, i) =>
        item === 'separator' ? (
          <div key={`sep-${i}`} className="my-1 mx-1 h-px bg-border" />
        ) : (
          <div
            key={item.label}
            className="relative"
            onMouseEnter={() => item.submenu && setSubmenuIndex(i)}
          >
            <button
              className={cn(
                'flex w-full items-center gap-2 px-2 py-1 text-sm text-left outline-none',
                'hover:bg-accent hover:text-accent-foreground',
                submenuIndex === i && 'bg-accent text-accent-foreground',
                item.danger && 'text-destructive hover:bg-destructive/10 hover:text-destructive',
                item.disabled && 'pointer-events-none opacity-50',
              )}
              disabled={item.disabled}
              onClick={() => item.action && run(item.action)}
            >
              <span className="flex-1">{item.label}</span>
              {item.shortcut && (
                <span className="text-xs text-muted-foreground">{item.shortcut}</span>
              )}
              {item.submenu && (
                <svg className="size-3.5 ml-1 text-muted-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              )}
            </button>
            {item.submenu && submenuIndex === i && (
              <Submenu items={item.submenu} parentRef={ref} onClose={onClose} />
            )}
          </div>
        ),
      )}
    </div>
  )
}
