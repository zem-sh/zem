import { paneRegistry } from './registry'

interface PaneViewRendererProps {
  kind: string
  paneId: number
  isFocused: boolean
}

export function PaneViewRenderer({ kind, paneId, isFocused }: PaneViewRendererProps) {
  const descriptor = paneRegistry.get(kind)

  if (!descriptor) {
    const fallback = paneRegistry.get('terminal')
    if (fallback) {
      const Component = fallback.component
      return <Component key={paneId} id={paneId} isFocused={isFocused} />
    }
    return (
      <div className="flex items-center justify-center w-full h-full text-muted-foreground text-sm">
        Unknown pane: {kind}
      </div>
    )
  }

  const Component = descriptor.component
  return <Component key={paneId} id={paneId} isFocused={isFocused} />
}
