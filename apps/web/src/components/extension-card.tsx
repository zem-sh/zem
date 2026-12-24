import type { ReactNode } from 'react'
import { Settings01Icon } from '@hugeicons/core-free-icons'
import { Icon, type PaneIcon } from '@zem-sh/ui'

export interface ExtensionCardPane {
  key: string
  icon: PaneIcon
  title: string
  description?: string
  /** Show the gear on the right of the tile (the pane has settings). */
  settingsIcon?: boolean
  /** Clicking the tile opens the pane's settings; omit for an inert tile. */
  onSettings?: () => void
  /** Dashed placeholder for a pane declared by the server but not loaded here. */
  dashed?: boolean
}

/**
 * Shared extension/addon card used by Settings → Extensions and Server
 * Settings → Add-ons, so both surfaces render the same header, meta line and
 * pane tile grid.
 */
export function ExtensionCard({
  icon,
  name,
  version,
  core = false,
  badges,
  actions,
  description,
  meta,
  panes,
}: {
  icon: PaneIcon
  name: string
  version?: string
  core?: boolean
  badges?: ReactNode
  actions?: ReactNode
  description?: string
  meta: ReactNode
  panes: ExtensionCardPane[]
}) {
  return (
    <div>
      {/* Group header, mirroring the pane-settings group title row. */}
      <div className="flex items-center gap-2 p-2">
        <Icon icon={icon} size="sm" className="shrink-0 text-muted-foreground" />
        <span className="text-xs font-medium text-foreground truncate">{name}</span>
        {version && (
          <span className="text-[10px] text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded-md shrink-0">
            v{version.replace(/^v/, '')}
          </span>
        )}
        {core && <span className="text-[10px] text-muted-foreground shrink-0">core</span>}
        {badges}
        {actions && <div className="ml-auto flex items-center gap-1 shrink-0">{actions}</div>}
      </div>
      {description && (
        <p className="px-2 pb-2 text-[11px] text-muted-foreground line-clamp-2">{description}</p>
      )}
      <div className="flex items-center gap-3 flex-wrap text-[10px] text-muted-foreground px-2 pb-2">
        {meta}
      </div>
      <div className="grid grid-cols-2 xl:grid-cols-3 gap-1.5">
        {panes.map(pane => {
          if (pane.dashed) {
            return (
              <div
                key={pane.key}
                title={pane.description}
                className="flex items-center gap-2 rounded-md border border-dashed border-border px-2 py-1.5 opacity-60"
              >
                <Icon icon={pane.icon} size="sm" className="shrink-0 text-muted-foreground" />
                <span className="text-xs text-muted-foreground truncate flex-1">{pane.title}</span>
              </div>
            )
          }
          const content = (
            <>
              <Icon icon={pane.icon} size="lg" className="shrink-0 text-muted-foreground" />
              <span className="text-xs text-foreground truncate flex-1">{pane.title}</span>
              {pane.settingsIcon && (
                <Icon icon={Settings01Icon} size="lg" className="shrink-0 text-muted-foreground" />
              )}
            </>
          )
          if (!pane.onSettings) {
            return (
              <div
                key={pane.key}
                title={pane.description}
                className="flex items-center gap-2 rounded-md p-3 bg-secondary text-left"
              >
                {content}
              </div>
            )
          }
          return (
            <button
              key={pane.key}
              type="button"
              title={pane.description}
              onClick={pane.onSettings}
              className="flex items-center gap-2 rounded-md p-3 bg-secondary text-left transition-colors cursor-pointer hover:bg-secondary/80"
            >
              {content}
            </button>
          )
        })}
      </div>
    </div>
  )
}
