import { memo } from 'react'
import { paneRegistry } from './registry'

interface PaneViewRendererProps {
  kind: string
  paneId: number
  isFocused: boolean
  sessionId?: string
}

export const PaneViewRenderer = memo(function PaneViewRenderer({ kind, paneId, isFocused, sessionId }: PaneViewRendererProps) {
  const descriptor = paneRegistry.get(kind)
  const componentKey = `${paneId}`

  if (!descriptor) {
    const fallback = paneRegistry.get('terminal')
    if (fallback) {
      const Component = fallback.component
      return <Component key={componentKey} paneId={paneId} isFocused={isFocused} sessionId={sessionId} />
    }
    return (
      <div className="flex items-center justify-center w-full h-full text-muted-foreground text-sm">
        Unknown pane: {kind}
      </div>
    )
  }

  const Component = descriptor.component
  return <Component key={componentKey} paneId={paneId} isFocused={isFocused} sessionId={sessionId} />
})
