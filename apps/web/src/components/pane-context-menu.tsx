import { useLayoutStore } from '@/store/layout-store'
import { paneRegistry } from '@zem/pane'
import { paneApi } from '@/lib/api'
import { resolvePaneTitle } from '@/lib/pane-title'
import { createPane, deletePane, clonePane, savePreset, togglePanePinned } from '@/lib/queries'
import { useDialogStore } from '@/store/dialog-store'
import { useContextMenuStore } from '@/store/context-menu-store'
import { createCollectionsMenuEntry } from './pane-collections-menu'

export function showPaneContextMenu(
  e: React.MouseEvent,
  pane: { id: number; kind: string },
  extra?: { targetPath?: string }
) {
  e.preventDefault()
  e.stopPropagation()

  const s = useLayoutStore.getState()
  const wsIdx = s.focusedWs
  const project = s.projects[wsIdx]
  if (!project) return

  const focusedTab= project.tabs.find(t => t.id === project.focusedTabId) ?? project.tabs[0]
  if (!focusedTab) return

  const columnId = (() => {
    const found = focusedTab.panes.find(p => p.id === pane.id)
    if (found) return found.columnId
    return focusedTab.panes[0]?.columnId
  })()

  const colPanes = focusedTab.panes.filter(p => p.columnId === columnId)
  const totalPanesInColumn = colPanes.length
  const colIdx = focusedTab.columns.findIndex(c => c.id === columnId)

  const paneDescriptor = paneRegistry.get(pane.kind)
  const paneActions = paneDescriptor?.contextMenuActions?.(pane.id, extra?.targetPath) ?? []
  const allPanes = paneRegistry.getAll()

  const newPaneChildren = allPanes.map(p => ({
    type: 'item' as const,
    label: p.title,
    onClick: () => {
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
        useLayoutStore.getState().focusNewPane(project.id, newColId, 0, created.id)
      }).catch(() => {})
    },
  }))

  const splitDownChildren = allPanes.map(p => ({
    type: 'item' as const,
    label: p.title,
    onClick: () => {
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
        useLayoutStore.getState().focusNewPane(project.id, columnId!, totalPanesInColumn, created.id)
      }).catch(() => {})
    },
  }))

  const collectionsEntry = createCollectionsMenuEntry(pane.id)

  const items = [
    ...(paneActions.length > 0
      ? [
          ...paneActions.map(a => ({
            type: 'item' as const,
            label: a.label,
            onClick: a.action,
          })),
          { type: 'separator' as const },
        ]
      : []),
    {
      type: 'item' as const, label: 'Rename', onClick: () => {
        const current = focusedTab.panes.find(p => p.id === pane.id)
        const currentName = current ? resolvePaneTitle(current) : ''
        const newName = window.prompt('Rename pane:', currentName)
        if (newName !== null && newName !== currentName) {
          paneApi.update(pane.id, { name: newName }).catch(console.error)
        }
      },
    },
    ...(collectionsEntry ? [collectionsEntry] : []),
    { type: 'item' as const, label: 'Duplicate', onClick: () => clonePane(pane.id).catch(() => {}) },
    {
      type: 'item' as const, label: 'Pin to Sidebar', onClick: () => togglePanePinned(pane.id, true).catch(() => {}),
    },
    {
      type: 'item' as const, label: 'Save as Preset…', onClick: async () => {
        const current = focusedTab.panes.find(p => p.id === pane.id)
        const currentName = current ? resolvePaneTitle(current) : pane.kind
        const name = await useDialogStore.getState().showTextEdit({ title: 'Save pane as preset', defaultValue: currentName })
        if (name) savePreset('pane', pane.id, name).catch(() => {})
      },
    },
    { type: 'item' as const, label: 'New Pane', children: newPaneChildren },
    { type: 'item' as const, label: 'Split Down', children: splitDownChildren },
    { type: 'item' as const, label: 'Close Pane', danger: true, onClick: () => deletePane(pane.id).catch(() => {}) },
    { type: 'separator' as const },
    { type: 'item' as const, label: 'Move Up', onClick: () => s.movePaneUp(wsIdx, pane.id) },
    { type: 'item' as const, label: 'Move Down', onClick: () => s.movePaneDown(wsIdx, pane.id) },
    { type: 'item' as const, label: 'Move Left', onClick: () => s.movePaneLeft(wsIdx, pane.id) },
    { type: 'item' as const, label: 'Move Right', onClick: () => s.movePaneRight(wsIdx, pane.id) },
  ]

  useContextMenuStore.getState().show(e.clientX, e.clientY, items)
}
