import { useEffect, useRef } from 'react'
import { useTilingStore, type PaneKind } from '@/store/tiling-store'
import { cn } from '@/lib/utils'

function dispatchPaneAction(paneId: number, action: string) {
  window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action } }))
}

interface PaneContextMenuProps {
  open: boolean
  x: number
  y: number
  wsIdx: number
  tileIdx: number
  paneIdx: number
  paneId: number
  paneKind: PaneKind
  onClose: () => void
}

export function PaneContextMenu({
  open,
  x,
  y,
  wsIdx,
  tileIdx,
  paneIdx,
  paneId,
  paneKind,
  onClose,
}: PaneContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const el = ref.current
    if (!el) return

    const onPointerDown = (e: PointerEvent) => {
      if (!el.contains(e.target as Node)) onClose()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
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
  const totalPanes = ws?.tiles[tileIdx]?.panes.length ?? 1
  const totalTiles = ws?.tiles.length ?? 1

  const run = (fn: () => void) => {
    fn()
    onClose()
  }

  const items: Array<
    | { label: string; shortcut?: string; disabled?: boolean; danger?: boolean; action: () => void }
    | 'separator'
  > = [
    {
      label: 'New Terminal',
      shortcut: '⌘S',
      action: () => s.splitDown(wsIdx, tileIdx, 'terminal'),
    },
    {
      label: 'New Explorer',
      shortcut: '⌘E',
      action: () => s.splitDown(wsIdx, tileIdx, 'explorer'),
    },
    {
      label: 'New REST Client',
      action: () => s.splitDown(wsIdx, tileIdx, 'rest-client'),
    },
    {
      label: 'New Database',
      action: () => s.splitDown(wsIdx, tileIdx, 'db'),
    },
    'separator',
    {
      label: 'Close Pane',
      shortcut: '⌘W',
      danger: true,
      action: () => s.closePane(wsIdx, tileIdx, paneIdx),
    },
    {
      label: 'Close Tile',
      shortcut: '⌘⇧C',
      danger: true,
      action: () => s.closeTile(wsIdx, tileIdx),
    },
    ...(paneKind === 'terminal'
      ? ([
          'separator' as const,
          {
            label: 'Clear Screen',
            action: () => dispatchPaneAction(paneId, 'clear'),
          },
        ]
        )
      : []),
    ...(paneKind === 'explorer'
      ? ([
          'separator' as const,
          {
            label: 'Refresh',
            action: () => dispatchPaneAction(paneId, 'refresh'),
          },
        ]
        )
      : []),
    'separator',
    {
      label: 'Move Up',
      shortcut: '⇧K',
      disabled: paneIdx === 0,
      action: () => s.movePaneUp(wsIdx, tileIdx, paneIdx),
    },
    {
      label: 'Move Down',
      shortcut: '⇧J',
      disabled: paneIdx === totalPanes - 1,
      action: () => s.movePaneDown(wsIdx, tileIdx, paneIdx),
    },
    {
      label: 'Move Left',
      shortcut: '⇧H',
      disabled: tileIdx === 0,
      action: () => s.movePaneLeft(wsIdx, tileIdx, paneIdx),
    },
    {
      label: 'Move Right',
      shortcut: '⇧L',
      disabled: tileIdx === totalTiles - 1,
      action: () => s.movePaneRight(wsIdx, tileIdx, paneIdx),
    },
  ]

  return (
    <div
      ref={ref}
      tabIndex={-1}
      className="fixed z-50 min-w-44 py-1 rounded-lg bg-popover text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none"
      style={{ left: x, top: y }}
    >
      {items.map((item, i) =>
        item === 'separator' ? (
          <div key={`sep-${i}`} className="my-1 mx-1 h-px bg-border" />
        ) : (
          <button
            key={item.label}
            className={cn(
              'flex w-full items-center gap-2 px-2 py-1 text-sm text-left outline-none',
              'focus:bg-accent focus:text-accent-foreground',
              item.danger && 'text-destructive focus:bg-destructive/10 focus:text-destructive',
              item.disabled && 'pointer-events-none opacity-50',
            )}
            disabled={item.disabled}
            onClick={() => run(item.action)}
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
