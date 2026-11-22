import { useLayoutStore } from '@/store/layout-store'
import { findTabForPane } from '@/store/layout-helpers'
import { resolvePaneTitle } from '@/lib/pane-title'

const FALLBACK_TITLE = 'Zem'

function formatTitle(): string {
  const { sessions, focusedWs, focusedPaneId } = useLayoutStore.getState()
  const session = sessions[focusedWs]
  if (!session) return FALLBACK_TITLE

  if (focusedPaneId != null) {
    const tab = findTabForPane(session, focusedPaneId)
    const pane = tab?.panes.find(p => p.id === focusedPaneId)
    if (pane) {
      const paneTitle = resolvePaneTitle(pane)
      if (paneTitle && paneTitle !== 'Pane') {
        return `${paneTitle} · ${session.name}`
      }
    }
  }
  return session.name || FALLBACK_TITLE
}

/**
 * Keep the browser tab title in sync with the active pane → active session.
 * Subscribes to the layout store and updates `document.title` on every change.
 * Returns an unsubscribe function for cleanup.
 */
export function setupTitleSync(): () => void {
  const update = () => {
    document.title = formatTitle()
  }
  update()
  return useLayoutStore.subscribe(update)
}