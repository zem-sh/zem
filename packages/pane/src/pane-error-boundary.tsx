import { Component, type ErrorInfo, type ReactNode } from 'react'

interface PaneErrorBoundaryProps {
  /** Human-readable pane kind, shown in the fallback UI and logs. */
  kind: string
  children: ReactNode
}

interface PaneErrorBoundaryState {
  error: unknown
}

/**
 * Catch render/lifecycle/effect errors from one pane so a crashing extension
 * pane shows a local fallback instead of unmounting the whole React root
 * (React unmounts the entire tree when no boundary catches). Errors in event
 * handlers, timers and promises are not caught here — they do not crash React.
 */
export class PaneErrorBoundary extends Component<PaneErrorBoundaryProps, PaneErrorBoundaryState> {
  state: PaneErrorBoundaryState = { error: undefined }

  static getDerivedStateFromError(error: unknown): PaneErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(`[pane] pane "${this.props.kind}" crashed:`, error, info.componentStack)
  }

  render(): ReactNode {
    if (this.state.error !== undefined) {
      const message = this.state.error instanceof Error ? this.state.error.message : String(this.state.error)
      return (
        <div className="flex flex-col items-center justify-center gap-3 w-full h-full p-4 text-center">
          <div className="text-sm text-destructive">Pane "{this.props.kind}" crashed</div>
          <div className="max-w-full overflow-auto text-xs text-muted-foreground font-mono">{message}</div>
          <button
            type="button"
            className="px-3 py-1.5 text-xs rounded-md border bg-transparent hover:bg-muted"
            onClick={() => this.setState({ error: undefined })}
          >
            Reload pane
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
