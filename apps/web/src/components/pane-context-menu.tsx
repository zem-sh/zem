import { useLayoutStore } from '@/store/layout-store'
import { paneRegistry } from '@zem-sh/pane'
import { paneApi } from '@/lib/api'
import { resolvePaneTitle } from '@/lib/pane-title'
import { deletePane, clonePane, savePreset, togglePanePinned, movePaneToTab } from '@/lib/queries'
import { useDialogStore } from '@/store/dialog-store'
import { useContextMenuStore } from '@/store/context-menu-store'
import { createCollectionsMenuEntry } from './pane-collections-menu'
import { renderIconOrEmoji } from '@/lib/pane-icons'
import { getPaneVariants, openPane, openPaneVariant } from '@/lib/pane-variants'

export function showPaneContextMenu(
  e: React.MouseEvent,
  pane: { id: number; kind: string },
  extra?: { targetPath?: string }
) {
  e.preventDefault()
  e.stopPropagation()

  const s = useLayoutStore.getState()
  const wsIdx = s.focusedWs
  const session = s.sessions[wsIdx]
  if (!session) return

  const focusedTab= session.tabs.find(t => t.id === session.focusedTabId) ?? session.tabs[0]
  if (!focusedTab) return
  const tiling = (focusedTab.layoutType ?? 'tiling') === 'tiling'

  const paneDescriptor = paneRegistry.get(pane.kind)
  const paneActions = paneDescriptor?.contextMenuActions?.(pane.id, extra?.targetPath) ?? []
  const allPanes = paneRegistry.getAll()

  const paneEntries = (placement: 'tile' | 'right' | 'split-down', focusFirst: boolean) => allPanes.map(p => {
    const variants = getPaneVariants(p.id)
    return {
      type: 'item' as const,
      label: p.title,
      description: p.description,
      onClick: () => {
        // Focus the pane whose context menu we're on, then act beside it.
        if (focusFirst) useLayoutStore.getState().focusPaneById(pane.id)
        openPane(p.id, { placement })
      },
      chevronChildren: variants.length > 0
        ? variants.map(v => ({
          type: 'item' as const,
          label: v.title,
          description: v.description,
          icon: v.icon ? renderIconOrEmoji(v.icon, p.icon) : undefined,
          onClick: () => {
            if (focusFirst) useLayoutStore.getState().focusPaneById(pane.id)
            openPaneVariant(p.id, v, { placement })
          },
        }))
        : undefined,
    }
  })

  const newPaneChildren = paneEntries('tile', false)
  const splitDownChildren = paneEntries('split-down', true)
  const newPaneRightChildren = paneEntries('right', true)

  const collectionsEntry = createCollectionsMenuEntry(pane.id)

  // Other tabs in the focused session (the current one is omitted).
  const otherTabs = session.tabs.filter(t => t.id !== focusedTab.id)
  const moveToTabChildren = otherTabs.map(t => ({
    type: 'item' as const,
    label: t.name,
    onClick: () => movePaneToTab(pane.id, t.id).catch(() => {}),
  }))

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
        useDialogStore.getState().showTextEdit({
          title: 'Rename pane',
          defaultValue: currentName,
          confirmLabel: 'Rename',
        }).then((newName) => {
          if (newName !== null && newName !== currentName) {
            paneApi.update(pane.id, { name: newName }).catch(console.error)
          }
        })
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
    ...(tiling
      ? [
          { type: 'item' as const, label: 'New Pane to the Right', children: newPaneRightChildren },
          { type: 'item' as const, label: 'Split Down', children: splitDownChildren },
        ]
      : []),
    ...(otherTabs.length > 0
      ? [{ type: 'item' as const, label: 'Move to Tab', children: moveToTabChildren }]
      : []),
    { type: 'separator' as const },
    // Float/dock and minimize act on the pane that was right-clicked, and say
    // what they will do given the pane's current state.
    ...(() => {
      const state = focusedTab.panes.find(p => p.id === pane.id)?.layoutState
      const floating = !!state?.float
      const minimized = !!state?.minimized
      return [
        ...(tiling
          ? [{
              type: 'item' as const,
              label: floating ? 'Dock Pane' : 'Float Pane',
              binding: 'layout:float-pane',
              onClick: () => { void s.setPaneState(pane.id, { floating: !floating }) },
            }]
          : []),
        {
          type: 'item' as const,
          label: minimized ? 'Restore Pane' : 'Minimize Pane',
          binding: 'layout:minimize-pane',
          onClick: () => { void s.setPaneState(pane.id, { minimized: !minimized }) },
        },
      ]
    })(),
    { type: 'item' as const, label: 'Close Pane', binding: 'layout:close-pane', danger: true, onClick: () => deletePane(pane.id).catch(() => {}) },
    ...(tiling
      ? [
          { type: 'separator' as const },
          { type: 'item' as const, label: 'Move Up', binding: 'layout:move-pane-up', onClick: () => s.movePaneUp(wsIdx, pane.id) },
          { type: 'item' as const, label: 'Move Down', binding: 'layout:move-pane-down', onClick: () => s.movePaneDown(wsIdx, pane.id) },
          { type: 'item' as const, label: 'Move Left', binding: 'layout:move-pane-left', onClick: () => s.movePaneLeft(wsIdx, pane.id) },
          { type: 'item' as const, label: 'Move Right', binding: 'layout:move-pane-right', onClick: () => s.movePaneRight(wsIdx, pane.id) },
        ]
      : []),
  ]

  useContextMenuStore.getState().show(e.clientX, e.clientY, items)
}
