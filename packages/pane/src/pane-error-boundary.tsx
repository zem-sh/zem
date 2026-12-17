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
 * An error a pane reports on purpose. Panes that fail outside React — a socket
 * that never opens, a rejected init — have no stack worth showing, so they pass
 * the specifics as `details` and the boundary prints them under the message.
 */
export class PaneError extends Error {
  readonly details?: string

  constructor(message: string, options?: { details?: string; cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined)
    this.name = 'PaneError'
    this.details = options?.details
  }
}

/**
 * A readable description of anything a pane threw or reported. DOM events are
 * the reason this exists: `String(event)` is `"[object Event]"`, which tells the
 * user nothing about what failed.
 */
function describe(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() ? value : null
  if (value instanceof Error) return value.message || value.name || null
  if (typeof Event !== 'undefined' && value instanceof Event) {
    return value.type ? `${value.type} event` : 'event'
  }
  if (value && typeof value === 'object') {
    const { message, reason } = value as { message?: unknown; reason?: unknown }
    if (typeof message === 'string' && message) return message
    if (typeof reason === 'string' && reason) return reason
    try {
      const json = JSON.stringify(value)
      return json && json !== '{}' ? json : null
    } catch {
      return null
    }
  }
  return value == null ? null : String(value)
}

/** A stack without its first line — the message is already shown above it. */
function stackDetails(error: Error): string | null {
  const stack = error.stack
  if (!stack) return null
  const firstBreak = stack.indexOf('\n')
  const rest = firstBreak === -1 ? '' : stack.slice(firstBreak + 1).trim()
  return rest || null
}

/**
 * Coerce anything a pane caught into a `PaneError`, so the boundary always has
 * a message and, where there is one, details.
 */
export function toPaneError(value: unknown, fallbackMessage = 'Unknown error'): PaneError {
  if (value instanceof PaneError) return value
  if (value instanceof Error) {
    return new PaneError(value.message || fallbackMessage, {
      details: stackDetails(value) ?? undefined,
      cause: value,
    })
  }
  return new PaneError(describe(value) ?? fallbackMessage)
}

/**
 * Catch render/lifecycle/effect errors from one pane so a crashing extension
 * pane shows a local fallback instead of unmounting the whole React root
 * (React unmounts the entire tree when no boundary catches). Errors in event
 * handlers, timers and promises are not caught here — they do not crash React;
 * a pane that hits one reports it by throwing a `PaneError` from render.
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
    const { error } = this.state
    if (error === undefined) return this.props.children

    const message = describe(error) ?? 'Unknown error'
    const details =
      error instanceof PaneError
        ? (error.details ?? null)
        : error instanceof Error
          ? stackDetails(error)
          : null

    return (
      <div className="flex flex-col items-center justify-center gap-3 w-full h-full p-4 text-center">
        <div className="text-sm text-destructive">Pane "{this.props.kind}" crashed</div>
        <div className="max-w-full overflow-auto text-xs text-muted-foreground font-mono">{message}</div>
        {details && (
          <pre className="max-w-full max-h-40 overflow-auto text-left text-[11px] leading-relaxed text-muted-foreground font-mono whitespace-pre-wrap break-words">
            {details}
          </pre>
        )}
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
}
