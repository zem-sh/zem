import { paneRegistry } from './registry'

interface PaneViewRendererProps {
  kind: string
  paneUuid: string
  isFocused: boolean
  sessionId?: string
}

export function PaneViewRenderer({ kind, paneUuid, isFocused, sessionId }: PaneViewRendererProps) {
  const descriptor = paneRegistry.get(kind)
  const componentKey = paneUuid

  if (!descriptor) {
    const fallback = paneRegistry.get('terminal')
    if (fallback) {
      const Component = fallback.component
      return <Component key={componentKey} paneUuid={paneUuid} isFocused={isFocused} sessionId={sessionId} />
    }
    return (
      <div className="flex items-center justify-center w-full h-full text-muted-foreground text-sm">
        Unknown pane: {kind}
      </div>
    )
  }

  const Component = descriptor.component
  return <Component key={componentKey} paneUuid={paneUuid} isFocused={isFocused} sessionId={sessionId} />
}
