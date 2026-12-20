import type { ReactNode } from 'react'
import type { PaneIcon } from '@zem-sh/pane'
import { cn } from '@/lib/utils'
import { renderIconOrEmoji } from '@/lib/pane-icons'
import { Tooltip, TooltipContent, TooltipTrigger } from '@zem-sh/ui'

/**
 * Agent state persisted by the terminal addon under pane `extra.agent`.
 * The pane only lands in the Agents collection while this object exists.
 * The agent *status* is not stored here — it lives in the pane's own `status`
 * field (the addon drives it), so this object carries identity + message only.
 */
export type AgentInfo = {
  kind?: string
  display?: string
  message?: string
  process?: string
}

/** Pull `extra.agent` off a pane's extra data, if present. */
export function getPaneAgent(extra?: Record<string, unknown> | null): AgentInfo | undefined {
  const agent = extra?.agent
  if (agent && typeof agent === 'object' && !Array.isArray(agent)) {
    return agent as AgentInfo
  }
  return undefined
}

/**
 * A pane icon with a hover tooltip for coding-agent panes. The terminal addon
 * drives both halves: an agent's mark is a file the addon ships
 * (`image:agent-<id>.svg`), and `extra.agent` says which agent is running.
 * Hovering the icon shows the agent's display name and the matched process.
 * A pane with no agent renders exactly as before — no tooltip, same fallback.
 */
export function AgentPaneIcon({
  icon,
  agent,
  fallback,
  className,
  addonId,
}: {
  icon: string | null | undefined
  agent?: AgentInfo | null
  fallback?: PaneIcon | ReactNode
  className?: string
  /** The pane's extension, for an icon that names one of its own files. */
  addonId?: string
}) {
  const glyph = renderIconOrEmoji(icon ?? null, fallback, className, addonId)
  if (!agent) return <>{glyph}</>
  const name = agent.display || 'Coding agent'
  const process = agent.process
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span className={cn('inline-flex items-center justify-center', className)} />}
      >
        {glyph}
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium leading-none">{name}</span>
          {process && (
            <span className="text-[10px] leading-none text-muted-foreground">{process}</span>
          )}
        </div>
      </TooltipContent>
    </Tooltip>
  )
}
