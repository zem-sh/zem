// ─── Actions source ───────────────────────────────────────────────────────────
// Session, pane and layout commands. Everything here mutates through the
// layout store or the server; the palette closes before `run` executes.

import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useRegisteredPanes } from '@zem-sh/pane'
import { useSidebar } from '@/components/sidebar'
import { useDialogStore } from '@/store/dialog-store'
import { useLayoutStore, getActivePanes, getActiveTab, applyLayoutSnapshot } from '@/store/layout-store'
import { layoutApi } from '@/lib/api'
import { centerVisibleColumns, revealFocusedColumn } from '@/lib/tiling-scroll'
import { useZenModeStore } from '@/store/zen-mode-store'
import { resolvePaneTitle } from '@/lib/pane-title'
import { openPaneVariant, usePaneVariants } from '@/lib/pane-variants'
import {
  createSession,
  deletePane,
  deletePanes,
  deleteSession,
  runLayoutOp,
  setPanesMinimized,
  movePaneToTab,
  updatePane,
  updateSession,
  updateTab,
  useDeleteTab,
} from '@/lib/queries'
import { LAST_TAB_CONFIRM_KEY } from '@/lib/confirm-dialog'
import {
  AppWindowIcon,
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  ArrowUp01Icon,
  ArrowUpFromLineIcon,
  Cancel01Icon,
  Edit03Icon,
  FocusIcon,
  FolderTreeIcon,
  LayoutGridIcon,
  MinusSignIcon,
  PanelRightCloseIcon,
  PlayIcon,
  PlusIcon,
  SquareSplitHorizontalIcon,
  TrashIcon,
} from '@hugeicons/core-free-icons'
import { glyph, type PaletteDeps, type PaletteItem } from '../types'

/**
 * Variants of one "new pane" command answer in this order: the plain command,
 * then the new column, then the split. Their titles differ only by a suffix,
 * and a longer title scores marginally higher, so the order needs saying.
 */
const NEW_PANE_PRIORITY = { plain: 0.02, right: 0.01, split: 0 } as const

export function useActionsSource(deps: PaletteDeps): PaletteItem[] {
  // Rebuild the pane commands when panes register late (core extension install).
  const registeredPanes = useRegisteredPanes()
  const variantsByPane = usePaneVariants()
  const deleteTab = useDeleteTab()
  const { toggleSidebar } = useSidebar()
  const { sessions, focusedWs, focusedPaneId } = useLayoutStore(
    useShallow((s) => ({
      sessions: s.sessions,
      focusedWs: s.focusedWs,
      focusedPaneId: s.focusedPaneId,
    })),
  )

  return useMemo(() => {
    const items: PaletteItem[] = [
      {
        id: 'new-session',
        title: 'New session',
        description: 'Create a new session',
        keywords: ['new session', 'create session', 'add session'],
        icon: glyph(PlusIcon),
        run: () => {
          createSession(`untitled ${sessions.length + 1}`).catch(() => {})
        },
      },
      {
        id: 'rename-session',
        title: 'Rename session',
        description: 'Rename the current session',
        keywords: ['rename session', 'change session name'],
        icon: glyph(Edit03Icon),
        run: () => {
          const session = sessions[focusedWs]
          if (!session) return
          void useDialogStore
            .getState()
            .showTextEdit({
              title: 'Rename session',
              defaultValue: session.name,
              confirmLabel: 'Rename',
            })
            .then((name) => {
              if (name && name !== session.name) updateSession(session.id, name).catch(() => {})
            })
        },
      },
      {
        id: 'rename-pane',
        title: 'Rename pane',
        description: 'Rename the focused pane',
        keywords: ['rename pane', 'change pane name', 'rename focused pane'],
        icon: glyph(Edit03Icon),
        run: () => {
          const state = useLayoutStore.getState()
          const session = state.sessions[state.focusedWs]
          const pane = session
            ? getActivePanes(session).find((p) => p.id === state.focusedPaneId)
            : undefined
          if (!pane) return
          const currentName = resolvePaneTitle(pane)
          void useDialogStore
            .getState()
            .showTextEdit({
              title: 'Rename pane',
              defaultValue: currentName,
              confirmLabel: 'Rename',
            })
            .then((name) => {
              if (name && name !== currentName) updatePane(pane.id, { name }).catch(() => {})
            })
        },
      },
      {
        id: 'rename-tab',
        title: 'Rename tab',
        description: 'Rename the current tab',
        keywords: ['rename tab', 'change tab name', 'rename current tab'],
        icon: glyph(Edit03Icon),
        run: () => {
          const state = useLayoutStore.getState()
          const session = state.sessions[state.focusedWs]
          const tab =
            session?.tabs.find((t) => t.id === (session.focusedTabId ?? session.tabs[0]?.id)) ??
            session?.tabs[0]
          if (!tab) return
          void useDialogStore
            .getState()
            .showTextEdit({ title: 'Rename tab', defaultValue: tab.name, confirmLabel: 'Rename' })
            .then((name) => {
              if (name && name !== tab.name) updateTab(tab.id, name).catch(() => {})
            })
        },
      },
      {
        id: 'delete-tab',
        title: 'Delete tab',
        description: 'Delete the current tab and all its panes',
        keywords: ['delete tab', 'remove tab', 'close tab', 'close current tab'],
        icon: glyph(TrashIcon),
        run: () => {
          const state = useLayoutStore.getState()
          const session = state.sessions[state.focusedWs]
          const tab =
            session?.tabs.find((t) => t.id === (session.focusedTabId ?? session.tabs[0]?.id)) ??
            session?.tabs[0]
          if (!tab) return
          void useDialogStore
            .getState()
            .showConfirm({
              title: 'Delete tab',
              message: `Delete tab "${tab.name}" and all its panes?`,
            })
            .then((confirmed) => {
              if (!confirmed) return
              if (session && session.tabs.length === 1) {
                void useDialogStore
                  .getState()
                  .showConfirm({
                    title: 'Delete Session',
                    message: `This will delete the session "${session.name}" and all its contents. Continue?`,
                    confirmLabel: 'Delete',
                    dontShowAgainKey: LAST_TAB_CONFIRM_KEY,
                  })
                  .then((ok) => {
                    if (ok) deleteTab.mutate(tab.id)
                  })
              } else {
                deleteTab.mutate(tab.id)
              }
            })
        },
      },
      {
        id: 'delete-session',
        title: 'Delete session',
        description: 'Delete the current session',
        keywords: ['delete session', 'remove session', 'close session'],
        icon: glyph(TrashIcon),
        run: () => {
          const session = sessions[focusedWs]
          if (!session) return
          void useDialogStore
            .getState()
            .showConfirm({
              title: 'Delete session',
              message: `Delete session "${session.name}"? This cannot be undone.`,
            })
            .then((ok) => {
              if (ok) deleteSession(session.id).catch(() => {})
            })
        },
      },
    ]

    for (const pane of registeredPanes) {
      const t = pane.title.toLowerCase()
      items.push({
        id: `new-${pane.id}-pane`,
        title: `New ${pane.title} pane`,
        description: pane.description ?? `Add a ${t} pane`,
        keywords: [`new ${t} pane`, `new ${t} tile`, t, `add ${t}`],
        icon: glyph(pane.icon),
        priority: NEW_PANE_PRIORITY.plain,
        leadSubject: t,
        run: () => {
          window.dispatchEvent(new CustomEvent('pane:new-tile', { detail: { kind: pane.id } }))
        },
      })
    }

    for (const pane of registeredPanes) {
      const paneId = pane.id ?? pane.kind
      const t = pane.title.toLowerCase()
      for (const variant of variantsByPane[paneId] ?? []) {
        const vt = variant.title.toLowerCase()
        items.push({
          id: `new-${paneId}-variant-${variant.id}`,
          title: `New ${pane.title}: ${variant.title}`,
          description: variant.description || `Open ${pane.title} with ${variant.title}`,
          keywords: [
            `new ${t} ${vt}`,
            `open ${t} ${vt}`,
            `new ${t} with ${vt}`,
            vt,
            t,
            variant.id,
            variant.description,
          ].filter(Boolean),
          icon: variant.icon ? { kind: 'addon', value: variant.icon } : glyph(pane.icon),
          priority: NEW_PANE_PRIORITY.plain,
          leadSubject: t,
          run: () => openPaneVariant(paneId, variant),
        })
      }
    }

    const focusedSession = sessions[focusedWs]
    const tiling = ((focusedSession ? getActiveTab(focusedSession)?.layoutType : undefined) ?? 'tiling') === 'tiling'

    if (tiling) {
    for (const pane of registeredPanes) {
      const t = pane.title.toLowerCase()
      items.push({
        id: `new-${pane.id}-right`,
        title: `New ${pane.title} pane (to the right)`,
        description: 'Insert a new column to the right of the focused pane',
        keywords: [`new ${t} to the right`, `new ${t} beside`, `${t} side`, 'new column'],
        icon: glyph(ArrowRight01Icon),
        priority: NEW_PANE_PRIORITY.right,
        leadSubject: t,
        run: () => {
          window.dispatchEvent(new CustomEvent('pane:new-tile-right', { detail: { kind: pane.id } }))
        },
      })
    }

    for (const pane of registeredPanes) {
      const t = pane.title.toLowerCase()
      items.push({
        id: `split-${pane.id}-down`,
        title: `New ${pane.title} pane (split down)`,
        description: `Split focused pane down with ${t}`,
        keywords: [`split ${t} down`, `new ${t} split`, t, 'split down'],
        icon: glyph(SquareSplitHorizontalIcon),
        priority: NEW_PANE_PRIORITY.split,
        leadSubject: t,
        run: () => {
          window.dispatchEvent(new CustomEvent('pane:split-down', { detail: { kind: pane.id } }))
        },
      })
    }
    }

    for (const pane of registeredPanes.filter((p) => p.launchSchema)) {
      const t = pane.title.toLowerCase()
      items.push({
        id: `new-${pane.id}-with-params`,
        title: `New ${pane.title} with parameters`,
        description: pane.description
          ? `${pane.description} — with saved parameters`
          : `Open a ${t} with saved launch parameters`,
        keywords: [`new ${t} with parameters`, `open ${t} with parameters`, `launch ${t}`, t],
        icon: glyph(PlayIcon),
        run: () => deps.onOpenLaunch(pane.id),
      })
    }

    if (!tiling) {
      const tabId = focusedSession?.focusedTabId ?? focusedSession?.tabs[0]?.id
      items.push(
        {
          id: 'cascade-windows',
          title: 'Cascade windows',
          description: 'Stack floating windows in a cascade',
          keywords: ['cascade', 'stack windows', 'arrange windows'],
          icon: glyph(AppWindowIcon),
          run: () => { if (tabId) void runLayoutOp(tabId, 'cascade') },
        },
        {
          id: 'tile-windows',
          title: 'Tile windows',
          description: 'Arrange floating windows in a grid',
          keywords: ['tile windows', 'grid windows', 'arrange windows'],
          icon: glyph(LayoutGridIcon),
          run: () => { if (tabId) void runLayoutOp(tabId, 'tile') },
        },
      )
    }

    if (tiling) {
      items.push(
        {
          id: 'float-pane',
          title: 'Float pane',
          description: 'Detach the focused pane from the grid into a floating window',
          keywords: ['float pane', 'floating', 'detach pane', 'pop out pane', 'undock pane'],
          icon: glyph(AppWindowIcon),
          shortcut: deps.shortcut('layout:float-pane'),
          run: () => {
            const state = useLayoutStore.getState()
            const session = state.sessions[state.focusedWs]
            const pane = session ? getActivePanes(session).find((p) => p.id === state.focusedPaneId) : undefined
            if (pane) void state.setPaneState(pane.id, { floating: !pane.layoutState?.float })
          },
        },
        {
          id: 'split-down',
          title: 'Split pane down',
          description: 'Split focused pane horizontally',
          keywords: ['split pane', 'split down', 'split terminal', 'horizontal split'],
          icon: glyph(SquareSplitHorizontalIcon),
          shortcut: deps.shortcut('layout:split-down'),
          run: () => {
            window.dispatchEvent(new CustomEvent('pane:split-down', { detail: {} }))
          },
        },
        {
          id: 'close-column',
          title: 'Delete column',
          description: 'Delete the focused column and all its panes',
          keywords: ['close column', 'remove column', 'delete column', 'close session tab'],
          icon: glyph(ArrowUpFromLineIcon),
          shortcut: deps.shortcut('layout:close-column'),
          run: () => {
            const state = useLayoutStore.getState()
            const session = state.sessions[state.focusedWs]
            if (!session) return
            const pane = getActivePanes(session).find((p) => p.id === state.focusedPaneId)
            if (!pane) return
            const colPanes = getActivePanes(session).filter((p) => p.columnId === pane.columnId)
            const tabId = session.focusedTabId ?? session.tabs[0]?.id
            if (tabId) void deletePanes(tabId, colPanes.map(p => p.id))
          },
        },
        {
          id: 'equalize-layout',
          title: 'Equalize layout',
          description: 'Give every column the same width and every pane the same height',
          keywords: ['equalize', 'balance', 'even columns', 'even panes'],
          icon: glyph(LayoutGridIcon),
          run: () => {
            const state = useLayoutStore.getState()
            const session = state.sessions[state.focusedWs]
            const tabId = session?.focusedTabId ?? session?.tabs[0]?.id
            if (tabId) void runLayoutOp(tabId, 'equalize')
          },
        },
        {
          id: 'maximize-column',
          title: 'Maximize column',
          description: 'Stretch the focused column to the full tab width, or restore its previous width',
          keywords: ['maximize', 'full width', 'restore column'],
          icon: glyph(LayoutGridIcon),
          shortcut: deps.shortcut('layout:toggle-full-width'),
          run: () => {
            const state = useLayoutStore.getState()
            const session = state.sessions[state.focusedWs]
            const pane = session ? getActivePanes(session).find(p => p.id === state.focusedPaneId) : undefined
            const tab = session ? getActiveTab(session) : undefined
            const col = tab?.columns.find(c => c.id === pane?.columnId)
            if (tab && col && !col.pin) {
              void layoutApi.command(tab.id, 'maximize_column', { column_id: col.id }).then(applyLayoutSnapshot)
            }
          },
        },
        {
          id: 'toggle-column-tabs',
          title: 'Toggle tabbed column',
          description: 'Show the focused column as tabs, or stack its panes again',
          keywords: ['tabs', 'tabbed column', 'stack column'],
          icon: glyph(LayoutGridIcon),
          shortcut: deps.shortcut('layout:toggle-column-tabs'),
          run: () => {
            const state = useLayoutStore.getState()
            const session = state.sessions[state.focusedWs]
            const pane = session ? getActivePanes(session).find(p => p.id === state.focusedPaneId) : undefined
            const tabId = session?.focusedTabId ?? session?.tabs[0]?.id
            if (tabId && pane) void layoutApi.command(tabId, 'toggle_column_display', { column_id: pane.columnId }).then(applyLayoutSnapshot)
          },
        },
        {
          id: 'pin-column-left',
          title: 'Pin column left',
          description: 'Keep the focused column on the left edge while the strip scrolls',
          keywords: ['pin column', 'pin left', 'pinned column'],
          icon: glyph(LayoutGridIcon),
          shortcut: deps.shortcut('layout:pin-column-left'),
          run: () => {
            const state = useLayoutStore.getState()
            const session = state.sessions[state.focusedWs]
            const pane = session ? getActivePanes(session).find(p => p.id === state.focusedPaneId) : undefined
            const tab = session ? getActiveTab(session) : undefined
            const col = tab?.columns.find(c => c.id === pane?.columnId)
            if (tab && col) void layoutApi.command(tab.id, 'pin_column', { column_id: col.id, edge: col.pin === 'left' ? null : 'left' }).then(applyLayoutSnapshot)
          },
        },
        {
          id: 'pin-column-right',
          title: 'Pin column right',
          description: 'Keep the focused column on the right edge while the strip scrolls',
          keywords: ['pin column', 'pin right', 'pinned column'],
          icon: glyph(LayoutGridIcon),
          shortcut: deps.shortcut('layout:pin-column-right'),
          run: () => {
            const state = useLayoutStore.getState()
            const session = state.sessions[state.focusedWs]
            const pane = session ? getActivePanes(session).find(p => p.id === state.focusedPaneId) : undefined
            const tab = session ? getActiveTab(session) : undefined
            const col = tab?.columns.find(c => c.id === pane?.columnId)
            if (tab && col) void layoutApi.command(tab.id, 'pin_column', { column_id: col.id, edge: col.pin === 'right' ? null : 'right' }).then(applyLayoutSnapshot)
          },
        },
        {
          id: 'center-column',
          title: 'Center column',
          description: 'Center the focused column in the tiling strip',
          keywords: ['center column', 'center focused column'],
          icon: glyph(LayoutGridIcon),
          shortcut: deps.shortcut('layout:center-column'),
          run: () => {
            const state = useLayoutStore.getState()
            const paneId = state.focusedPaneId
            if (!paneId) return
            const el = document.querySelector<HTMLElement>(`[data-pane-tile-id="${paneId}"]`)
            if (el) revealFocusedColumn(el, true, { forceCenter: true })
          },
        },
        {
          id: 'center-visible-columns',
          title: 'Center visible columns',
          description: 'Center the columns currently fully in view',
          keywords: ['center visible', 'center columns'],
          icon: glyph(LayoutGridIcon),
          shortcut: deps.shortcut('layout:center-visible-columns'),
          run: () => {
            const state = useLayoutStore.getState()
            const session = state.sessions[state.focusedWs]
            const tabId = session?.focusedTabId ?? session?.tabs[0]?.id
            if (!tabId) return
            const scroller = document.querySelector<HTMLElement>(
              `[data-tab-id="${tabId}"] [data-tiling-scroll-container]`,
            )
            if (scroller) centerVisibleColumns(scroller, true)
          },
        },
        {
          id: 'move-pane-up',
          title: 'Move pane up',
          description: 'Move focused pane up in the tile',
          keywords: ['move pane up', 'pane up', 'reorder pane'],
          icon: glyph(ArrowUp01Icon),
          shortcut: deps.shortcut('layout:move-pane-up'),
          run: () => {
            const state = useLayoutStore.getState()
            if (state.focusedPaneId) state.movePaneUp(state.focusedWs, state.focusedPaneId)
          },
        },
        {
          id: 'move-pane-down',
          title: 'Move pane down',
          description: 'Move focused pane down in the tile',
          keywords: ['move pane down', 'pane down', 'reorder pane'],
          icon: glyph(ArrowDown01Icon),
          shortcut: deps.shortcut('layout:move-pane-down'),
          run: () => {
            const state = useLayoutStore.getState()
            if (state.focusedPaneId) state.movePaneDown(state.focusedWs, state.focusedPaneId)
          },
        },
        {
          id: 'move-pane-left',
          title: 'Move pane left',
          description: 'Move focused pane to the left tile',
          keywords: ['move pane left', 'pane left', 'reorder pane'],
          icon: glyph(ArrowLeft01Icon),
          shortcut: deps.shortcut('layout:move-pane-left'),
          run: () => {
            const state = useLayoutStore.getState()
            if (state.focusedPaneId) state.movePaneLeft(state.focusedWs, state.focusedPaneId)
          },
        },
        {
          id: 'move-pane-right',
          title: 'Move pane right',
          description: 'Move focused pane to the right tile',
          keywords: ['move pane right', 'pane right', 'reorder pane'],
          icon: glyph(ArrowRight01Icon),
          shortcut: deps.shortcut('layout:move-pane-right'),
          run: () => {
            const state = useLayoutStore.getState()
            if (state.focusedPaneId) state.movePaneRight(state.focusedWs, state.focusedPaneId)
          },
        },
      )
    }

    items.push(
      {
        id: 'minimize-pane',
        title: 'Minimize pane',
        description: 'Take the focused pane out of the layout and park it in the tab bar',
        keywords: ['minimize pane', 'minimise pane', 'hide pane', 'park pane', 'restore pane'],
        icon: glyph(MinusSignIcon),
        shortcut: deps.shortcut('layout:minimize-pane'),
        run: () => {
          const state = useLayoutStore.getState()
          const session = state.sessions[state.focusedWs]
          const pane = session ? getActivePanes(session).find((p) => p.id === state.focusedPaneId) : undefined
          if (pane) void state.setPaneState(pane.id, { minimized: !pane.layoutState?.minimized })
        },
      },
      {
        id: 'minimize-all-panes',
        title: 'Minimize all panes',
        description: 'Park every visible pane in the tab bar',
        keywords: ['minimize all', 'park all panes', 'hide all panes'],
        icon: glyph(MinusSignIcon),
        run: () => {
          const state = useLayoutStore.getState()
          const session = state.sessions[state.focusedWs]
          const tab = session ? getActiveTab(session) : undefined
          if (!tab) return
          const ids = tab.panes.filter(p => !p.layoutState?.minimized).map(p => p.id)
          void setPanesMinimized(tab.id, ids, true)
        },
      },
      {
        id: 'close-pane',
        title: 'Close pane',
        description: 'Close the focused pane',
        keywords: ['close pane', 'remove pane', 'delete pane'],
        icon: glyph(Cancel01Icon),
        shortcut: deps.shortcut('layout:close-pane'),
        run: () => {
          const state = useLayoutStore.getState()
          if (state.focusedPaneId) deletePane(state.focusedPaneId).catch(() => {})
        },
      },
    )

    // Move-focused-pane-to-tab: one item per other tab in the focused session.
    const session = sessions[focusedWs]
    if (session && focusedPaneId) {
      const sourceTabId = session.tabs.find((t) => t.panes.some((p) => p.id === focusedPaneId))?.id
      for (const tab of session.tabs.filter((t) => t.id !== sourceTabId)) {
        items.push({
          id: `move-pane-to-tab:${tab.id}`,
          title: `Move pane to ${tab.name}`,
          description: `Move focused pane to the "${tab.name}" tab`,
          keywords: [
            'move pane to tab',
            `move to ${tab.name}`,
            tab.name,
            'move pane',
            'reassign pane',
            'relocate pane',
          ],
          icon: glyph(FolderTreeIcon),
          run: () => {
            const state = useLayoutStore.getState()
            if (state.focusedPaneId) movePaneToTab(state.focusedPaneId, tab.id).catch(() => {})
          },
        })
      }
    }

    items.push(
      {
        id: 'toggle-sidebar',
        title: 'Toggle sidebar',
        keywords: ['toggle sidebar', 'sidebar', 'panel', 'toggle panel'],
        icon: glyph(PanelRightCloseIcon),
        run: () => toggleSidebar(),
      },
      {
        id: 'toggle-zen-mode',
        title: 'Toggle zen mode',
        description: 'Hide sidebar, tab bar and status bar',
        keywords: ['zen mode', 'zen', 'focus', 'distraction free', 'hide sidebar', 'minimal'],
        icon: glyph(FocusIcon),
        shortcut: deps.shortcut('global:zen-mode'),
        run: () => useZenModeStore.getState().toggleZen(),
      },
      {
        id: 'open-overview',
        title: 'Open overview',
        description: 'Zoomed-out view of all sessions',
        keywords: ['overview', 'mission control', 'zoom out', 'all sessions', 'niri'],
        icon: glyph(LayoutGridIcon),
        shortcut: deps.shortcut('global:toggle-overview'),
        run: () => useLayoutStore.getState().toggleOverview(),
      },
    )

    return items
  }, [deps, registeredPanes, variantsByPane, deleteTab, toggleSidebar, sessions, focusedWs, focusedPaneId])
}
