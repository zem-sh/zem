import { memo, Suspense, lazy } from 'react'
import { useRegisteredPane } from './use-registry'
import { PaneErrorBoundary } from './pane-error-boundary'
import type { PaneAppTheme } from './types'

// A lazy component must be created once per loader function; creating it in
// render remounts the pane on every re-render and drops its state.
const lazyComponents = new WeakMap<() => Promise<unknown>, React.LazyExoticComponent<React.ComponentType<Record<string, unknown>>>>()

function lazyComponent(loader: () => Promise<unknown>): React.LazyExoticComponent<React.ComponentType<Record<string, unknown>>> {
  let component = lazyComponents.get(loader)
  if (!component) {
    component = lazy(loader as () => Promise<{ default: React.ComponentType<Record<string, unknown>> }>)
    lazyComponents.set(loader, component)
  }
  return component
}

interface PaneViewRendererProps {
  kind: string
  paneId: number
  isFocused: boolean
  isActive?: boolean
  sessionId?: string
  params?: Record<string, unknown>
  theme?: PaneAppTheme
}

export const PaneViewRenderer = memo(function PaneViewRenderer({ kind, paneId, isFocused, isActive = true, sessionId, params, theme }: PaneViewRendererProps) {
  // Panes register asynchronously (the core extension is imported after boot),
  // so the renderer must observe the registry rather than read it once.
  const descriptor = useRegisteredPane(kind)
  const componentKey = `${paneId}`

  if (!descriptor) {
    return (
      <div className="flex items-center justify-center w-full h-full text-muted-foreground text-sm">
        Unknown pane: {kind}
      </div>
    )
  }

  // Direct component (built-in panes)
  if (descriptor.component) {
    const Component = descriptor.component
    return (
      <PaneErrorBoundary kind={kind}>
        <Component key={componentKey} paneId={paneId} isFocused={isFocused} isActive={isActive} sessionId={sessionId} params={params} theme={theme} />
      </PaneErrorBoundary>
    )
  }

  // Lazy component (installed extensions)
  if (descriptor.lazyComponent) {
    const LazyComponent = lazyComponent(descriptor.lazyComponent)
    return (
      <PaneErrorBoundary kind={kind}>
        <Suspense fallback={<PaneLoading />}>
          <LazyComponent key={componentKey} paneId={paneId} isFocused={isFocused} isActive={isActive} sessionId={sessionId} params={params} theme={theme} />
        </Suspense>
      </PaneErrorBoundary>
    )
  }

  return (
    <div className="flex items-center justify-center w-full h-full text-muted-foreground text-sm">
      Renderer not available for: {kind}
    </div>
  )
})

function PaneLoading() {
  return (
    <div className="flex items-center justify-center w-full h-full">
      <div className="w-4 h-4 border-2 border-muted-foreground/30 border-t-muted-foreground rounded-full animate-spin" />
    </div>
  )
}
