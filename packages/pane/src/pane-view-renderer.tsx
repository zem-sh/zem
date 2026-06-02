import { paneRegistry } from './registry'

interface PaneViewRendererProps {
  kind: string
  paneId: number
  isFocused: boolean
  sessionId?: string
  paneUuid?: string
}

export function PaneViewRenderer({ kind, paneId, isFocused, sessionId, paneUuid }: PaneViewRendererProps) {
  const descriptor = paneRegistry.get(kind)
  const componentKey = paneUuid ?? String(paneId)

  if (!descriptor) {
    const fallback = paneRegistry.get('terminal')
    if (fallback) {
      const Component = fallback.component
      return <Component key={componentKey} id={paneId} isFocused={isFocused} sessionId={sessionId} paneUuid={paneUuid} />
    }
    return (
      <div className="flex items-center justify-center w-full h-full text-muted-foreground text-sm">
        Unknown pane: {kind}
      </div>
    )
  }

  const Component = descriptor.component
  return <Component key={componentKey} id={paneId} isFocused={isFocused} sessionId={sessionId} paneUuid={paneUuid} />
}
