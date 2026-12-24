import { useEffect, useRef } from 'react'
import { corePaneId } from '@/lib/core-extension'
import { createPane } from '@/lib/queries'
import { useLayoutStore, getActiveTab } from '@/store/layout-store'
import { useSettingsStore } from '@/store/settings-store'

/**
 * Host-level pane creation and close. These events must work on every engine,
 * including when TilingLayout is unmounted.
 */
export function useLayoutPaneEvents() {
  const pendingPaneKindsRef = useRef(new Set<string>())

  useEffect(() => {
    const onNewTile = (e: Event) => {
      const detail = (e as CustomEvent).detail as { kind?: unknown; params?: Record<string, unknown>; name?: unknown; wsId?: unknown } | undefined
      const kind = detail?.kind
      if (typeof kind !== 'string' || !kind) return
      const isPlainOpen = !detail?.params && !detail?.name
      if (isPlainOpen && pendingPaneKindsRef.current.has(kind)) return
      const paneId = corePaneId(kind)
      const params = detail?.params && typeof detail.params === 'object' ? detail.params : undefined
      const name = typeof detail?.name === 'string' ? detail.name : ''

      const state = useLayoutStore.getState()
      const session = typeof detail?.wsId === 'number'
        ? state.sessions.find(s => s.id === detail.wsId)
        : state.sessions[state.focusedWs]
      if (!session) return

      const tab = getActiveTab(session)
      if (!tab) return
      if (isPlainOpen) pendingPaneKindsRef.current.add(kind)

      const settings = useSettingsStore.getState()
      const floating = (tab.layoutType ?? 'tiling') === 'floating'
      createPane({
        tab_id: tab.id,
        kind: paneId,
        name,
        extra: params ? JSON.stringify(params) : undefined,
        ...(floating
          ? { hint: { w: settings.floatingDefaultWidth, h: settings.floatingDefaultHeight } }
          : { width: settings.defaultPaneWidth }),
      }).then(created => {
        useLayoutStore.getState().focusNewPane(session.id, 0, 0, created.id)
      }).catch(() => { }).finally(() => {
        if (isPlainOpen) pendingPaneKindsRef.current.delete(kind)
      })
    }

    const onClosePane = (e: Event) => {
      const paneId = (e as CustomEvent).detail?.paneId
      if (typeof paneId !== 'number') return
      import('@/lib/queries').then(({ deletePane }) => deletePane(paneId).catch(() => { }))
    }

    window.addEventListener('pane:new-tile', onNewTile)
    window.addEventListener('pane:close', onClosePane)
    return () => {
      window.removeEventListener('pane:new-tile', onNewTile)
      window.removeEventListener('pane:close', onClosePane)
    }
  }, [])
}