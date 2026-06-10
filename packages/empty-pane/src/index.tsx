import { useState, useEffect } from 'react'
import { paneRegistry, type PaneComponentProps } from '@maal/pane'
import './styles.css'

let addonApi: {
  runPaneCommand: (paneUuid: string, command: string, params?: string) => Promise<unknown>
} = { runPaneCommand: async () => null }

export function setAddonApi(api: typeof addonApi) {
  addonApi = api
}

export function EmptyPane({ paneUuid }: PaneComponentProps) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    addonApi.runPaneCommand(paneUuid, 'server_time').then((result) => {
      if (cancelled) return
      const r = result as { data?: { server_time?: boolean }; success?: boolean } | null
      if (r?.data?.server_time === true || r?.success === true) {
        setStatus('ready')
      } else {
        setError('server_time returned unexpected result')
        setStatus('error')
      }
    }).catch((e) => {
      if (cancelled) return
      setError(String(e))
      setStatus('error')
    })
    return () => { cancelled = true }
  }, [paneUuid])

  if (status === 'loading') {
    return (
      <div className="w-full h-full flex items-center justify-center bg-card text-primary rounded-lg border border-border text-sm">
        <span className="text-muted-foreground">Loading...</span>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className="w-full h-full flex items-center justify-center bg-card text-primary rounded-lg border border-border text-sm">
        <div className="flex flex-col items-center gap-2 text-destructive">
          <span>Error</span>
          <span className="text-xs text-muted-foreground">{error}</span>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full h-full flex items-center justify-center bg-card text-primary rounded-lg border border-border text-sm font-medium">
      <div className="flex flex-col items-center gap-2">
        <span>Empty Pane</span>
        <span className="text-xs text-muted-foreground/50">#{paneUuid}</span>
      </div>
    </div>
  )
}

export function registerEmptyPane(): void {
  paneRegistry.register({
    kind: 'empty',
    title: 'Empty',
    icon: () => <svg width={12} height={12}></svg>,
    component: EmptyPane,
    contextMenuActions: (paneUuid) => [
      {
        label: 'Clear',
        action: () => {
          window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId: paneUuid, action: 'clear' } }))
        }
      },
    ],
    registerKeyboardShortcuts() {
      return [
        {
          key: 'm',
          meta: true,
          description: 'New Empty pane',
          action: () => {
            window.dispatchEvent(new CustomEvent('pane:new-tile', { detail: { kind: 'empty' } }))
          },
        },
      ]
    },
  })
}
