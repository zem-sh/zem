import { useLayoutStore, getActiveTab } from '@/store/layout-store'
import { isMinimized } from '@/types/tiling'

/** Clients that do not know a tab's engine can still list and focus its panes. */
export function LayoutFallback({ reason }: { reason: string }) {
  const sessions = useLayoutStore(s => s.sessions)
  const focusedWs = useLayoutStore(s => s.focusedWs)
  const focusedPaneId = useLayoutStore(s => s.focusedPaneId)
  const focusPaneById = useLayoutStore(s => s.focusPaneById)
  const session = sessions[focusedWs]
  const tab = session ? getActiveTab(session) : undefined
  const panes = tab?.panes.filter(p => !isMinimized(p)) ?? []

  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <p className="text-sm text-muted-foreground">{reason}</p>
      <ul className="flex flex-col gap-1">
        {panes.map(pane => (
          <li key={pane.id}>
            <button
              type="button"
              className={`w-full rounded-md px-3 py-2 text-left text-sm ${
                pane.id === focusedPaneId ? 'bg-accent' : 'hover:bg-accent/60'
              }`}
              onClick={() => focusPaneById(pane.id)}
            >
              {pane.title || pane.kind}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
