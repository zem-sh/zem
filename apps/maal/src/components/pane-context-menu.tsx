import { useTilingStore } from '@/store/tiling-store'
import { paneRegistry } from '@maal/pane'
import { paneApi } from '@/lib/api'
import { invalidateQueries, createPane, deletePane } from '@/lib/queries'
import { Menu, Submenu } from '@tauri-apps/api/menu'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { LogicalPosition } from '@tauri-apps/api/dpi'

export async function showPaneContextMenu(
  e: React.MouseEvent,
  pane: { id: number; kind: string },
  extra?: { targetPath?: string }
) {
  e.preventDefault()
  e.stopPropagation()

  const s = useTilingStore.getState()
  const wsIdx = s.focusedWs
  const ws = s.workspaces[wsIdx]
  if (!ws) return

  const focusedTab = ws.tabs.find(t => t.id === ws.focusedTabId) ?? ws.tabs[0]
  if (!focusedTab) return

  const columnId = (() => {
    const found = focusedTab.panes.find(p => p.id === pane.id)
    if (found) return found.columnId
    return focusedTab.panes[0]?.columnId
  })()

  const rowIdx = (() => {
    const colPanes = focusedTab.panes.filter(p => p.columnId === columnId)
    return colPanes.findIndex(p => p.id === pane.id)
  })()

  const colPanes = focusedTab.panes.filter(p => p.columnId === columnId)
  const totalPanesInColumn = colPanes.length
  const totalColumns = focusedTab.columns.length
  const colIdx = focusedTab.columns.findIndex(c => c.id === columnId)

  const paneDescriptor = paneRegistry.get(pane.kind)
  const paneActions = paneDescriptor?.contextMenuActions?.(pane.id, extra?.targetPath) ?? []
  const allPanes = paneRegistry.getAll()

  const newPaneSubmenu = await Submenu.new({
    text: 'New Pane',
    items: allPanes.map(p => ({
      text: p.title,
      action: () => {
        const newColId = Math.random().toString(36).slice(2, 10)
        createPane({
          tab_id: focusedTab.id,
          kind: p.kind,
          name: "",
          width: 0.5,
          height: 1,
          position: focusedTab.columns.length,
          column_idx: focusedTab.columns.length,
          row_idx: 0,
        }).then(created => {
          useTilingStore.getState().focusNewPane(ws.id, newColId, 0, created.id)
        }).catch(() => {})
      },
    })),
  })

  const splitDownSubmenu = await Submenu.new({
    text: 'Split Down',
    items: allPanes.map(p => ({
      text: p.title,
      action: () => {
        createPane({
          tab_id: focusedTab.id,
          kind: p.kind,
          name: "",
          width: 1,
          height: 1,
          position: totalPanesInColumn,
          column_idx: colIdx,
          row_idx: totalPanesInColumn,
        }).then(created => {
          useTilingStore.getState().focusNewPane(ws.id, columnId!, totalPanesInColumn, created.id)
        }).catch(() => {})
      },
    })),
  })

  const items: ({ type: 'item'; text: string; action?: () => void; submenu?: Submenu } | { type: 'separator' })[] = [
    ...(paneActions.length > 0
      ? [
          ...paneActions.map(a => ({
            type: 'item' as const,
            text: a.label,
            action: a.action,
          })),
          { type: 'separator' as const },
        ]
      : []),
    {
      type: 'item', text: 'Rename', action: () => {
        const currentName = focusedTab.panes.find(p => p.id === pane.id)?.title ?? ''
        const newName = window.prompt('Rename pane:', currentName)
        if (newName !== null && newName !== currentName) {
          paneApi.update(pane.id, { name: newName }).then(() => {
            invalidateQueries({ queryKey: ['panes'] })
          }).catch(console.error)
        }
      },
    },
    { type: 'item', text: 'New Pane', submenu: newPaneSubmenu },
    { type: 'item', text: 'Split Down', submenu: splitDownSubmenu },
    { type: 'item', text: 'Close Pane', action: () => deletePane(pane.id).catch(() => {}) },
    { type: 'separator' },
    {
      type: 'item', text: 'Move Up', action: () => s.movePaneUp(wsIdx, pane.id),
    },
    {
      type: 'item', text: 'Move Down', action: () => s.movePaneDown(wsIdx, pane.id),
    },
    {
      type: 'item', text: 'Move Left', action: () => s.movePaneLeft(wsIdx, pane.id),
    },
    {
      type: 'item', text: 'Move Right', action: () => s.movePaneRight(wsIdx, pane.id),
    },
  ]

  const menuItems = items.map(item => {
    if (item.type === 'separator') {
      return { item: 'Separator' as const }
    }
    if (item.submenu) {
      return item.submenu
    }
    return {
      text: item.text,
      action: item.action,
    }
  })

  const menu = await Menu.new({ items: menuItems })
  const appWindow = getCurrentWindow()
  await menu.popup(new LogicalPosition(e.clientX, e.clientY), appWindow)
}
