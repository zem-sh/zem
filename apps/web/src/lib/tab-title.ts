import { useLayoutStore } from '@/store/layout-store'
import { findTabForPane } from '@/store/layout-helpers'
import { resolvePaneTitle } from '@/lib/pane-title'

const FALLBACK_TITLE = 'Zem'

function formatTitle(): string {
  const { projects, focusedWs, focusedPaneId } = useLayoutStore.getState()
  const project = projects[focusedWs]
  if (!project) return FALLBACK_TITLE

  if (focusedPaneId != null) {
    const tab = findTabForPane(project, focusedPaneId)
    const pane = tab?.panes.find(p => p.id === focusedPaneId)
    if (pane) {
      const paneTitle = resolvePaneTitle(pane)
      if (paneTitle && paneTitle !== 'Pane') {
        return `${paneTitle} · ${project.name}`
      }
    }
  }
  return project.name || FALLBACK_TITLE
}

/**
 * Keep the browser tab title in sync with the active pane → active project.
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