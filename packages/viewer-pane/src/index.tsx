import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePane, type PaneComponentProps, type PaneLaunchSchema } from '@zem/pane'
import { Download, Image as ImageIcon, Music2 } from 'lucide-react'
import { useCodeEditor } from './editor'
import { StatusBar } from './status-bar'
import { Toolbar } from './toolbar'
import { inlineUrl, normalizeViewerPayload, type NormalizedViewerPayload, type ViewerPayload } from './types'
import styles from './styles.css?inline'

if (typeof document !== 'undefined' && !document.querySelector('[data-pane-css="viewer"]')) {
  const style = document.createElement('style')
  style.textContent = styles
  style.setAttribute('data-pane-css', 'viewer')
  document.head.appendChild(style)
}

const paneRegistry = (window as any).__zemPaneRegistry

let addonApi: {
  runPaneQuery: (paneKind: string, query: string, params?: string, paneId?: number) => Promise<unknown>
} = { runPaneQuery: async () => null }

export function setAddonApi(api: typeof addonApi) {
  addonApi = api
}

function payloadFromParams(params?: Record<string, unknown>): Record<string, unknown> | undefined {
  const viewer = params?.viewer
  if (viewer && typeof viewer === 'object') return viewer as Record<string, unknown>
  const launch = params?.launch
  if (launch && typeof launch === 'object') return launch as Record<string, unknown>
  return params
}

function decodeBase64(value: string): string {
  try {
    return decodeURIComponent(escape(atob(value)))
  } catch {
    return ''
  }
}

function initialText(payload: NormalizedViewerPayload): string {
  if (payload.data == null) return ''
  return payload.encoding === 'base64' ? decodeBase64(payload.data) : payload.data
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Unable to load ${response.status} ${response.statusText}`)
  return response.text()
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length
}

export function ViewerPane({ paneId, isFocused, params, theme }: PaneComponentProps) {
  const rawPayload = payloadFromParams(params)
  const payload = useMemo(() => normalizeViewerPayload(rawPayload), [rawPayload])
  const [content, setContent] = useState('')
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null)
  const [loadedPayload, setLoadedPayload] = useState<NormalizedViewerPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState('Ready')
  const [error, setError] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const editorHostRef = useRef<HTMLDivElement>(null)
  const initialContentRef = useRef('')
  const currentPayload = loadedPayload ?? payload

  const { rootRef } = usePane(paneId, isFocused, () => {
    if (currentPayload?.kind === 'code') editorHostRef.current?.focus()
  }, (action) => {
    if (action === 'copy') copyContent().catch(() => {})
    if (action === 'download') downloadContent()
    if (action === 'reload') loadPayload().catch(() => {})
    if (action === 'close') window.dispatchEvent(new CustomEvent('pane:close', { detail: { paneId } }))
  })

  const loadPayload = useCallback(async () => {
    if (!payload) return
    setLoading(true)
    setError(null)
    setDirty(false)
    setLoadedUrl(null)
    setLoadedPayload(null)
    try {
      let nextPayload = payload
      if (payload.path) {
        const resolved = await addonApi.runPaneQuery(
          'viewer',
          'open_file',
          JSON.stringify({ path: payload.path }),
          paneId,
        )
        const resolvedPayload = normalizeViewerPayload(resolved as Record<string, unknown>)
        if (!resolvedPayload) throw new Error('Viewer addon returned an empty file payload')
        nextPayload = resolvedPayload
        setLoadedPayload(resolvedPayload)
      }
      if (nextPayload.kind === 'code' || nextPayload.kind === 'raw') {
        const next = nextPayload.data != null
          ? initialText(nextPayload)
          : nextPayload.url
            ? await fetchText(nextPayload.url)
            : ''
        initialContentRef.current = next
        setContent(next)
        setStatus(nextPayload.path ? 'Loaded from local file' : nextPayload.url ? 'Loaded from source' : 'Loaded from payload')
      } else {
        setLoadedUrl(inlineUrl(nextPayload))
        setStatus(nextPayload.path ? 'Loaded from local file' : nextPayload.url ? 'Loaded from source' : 'Loaded from payload')
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setStatus('Load failed')
    } finally {
      setLoading(false)
    }
  }, [payload, paneId])

  useEffect(() => {
    loadPayload().catch(() => {})
  }, [loadPayload])

  const copyContent = useCallback(async () => {
    if (!currentPayload) return
    if (currentPayload.kind === 'image' || currentPayload.kind === 'audio') {
      setStatus('Media cannot be copied as text')
      return
    }
    await navigator.clipboard.writeText(content)
    setStatus('Copied')
  }, [content, currentPayload])

  const downloadContent = useCallback(() => {
    if (!currentPayload) return
    const href = currentPayload.kind === 'code' || currentPayload.kind === 'raw'
      ? `data:${currentPayload.mimeType};charset=utf-8,${encodeURIComponent(content)}`
      : inlineUrl(currentPayload)
    if (!href) return
    const anchor = document.createElement('a')
    anchor.href = href
    anchor.download = currentPayload.filename || 'download'
    anchor.click()
    setStatus('Download started')
  }, [content, currentPayload])

  useCodeEditor(
    editorHostRef,
    content,
    currentPayload?.language ?? 'text',
    currentPayload?.editable ?? false,
    value => {
      setContent(value)
      setDirty(value !== initialContentRef.current)
      setStatus('Unsaved local changes')
    },
  )

  const renderBody = () => {
    if (!currentPayload) {
      return <div className="viewer-empty">Open this pane with a viewer payload.</div>
    }
    if (loading && !content && !loadedUrl) {
      return <div className="viewer-empty">Loading {currentPayload.filename}…</div>
    }
    if (error) return <div className="viewer-error">{error}</div>
    if (currentPayload.kind === 'image') {
      return <div className="viewer-media-wrap"><img className="viewer-image" src={loadedUrl ?? undefined} alt={currentPayload.filename} /></div>
    }
    if (currentPayload.kind === 'audio') {
      return <div className="viewer-audio-wrap"><div className="space-y-3 text-center"><Music2 className="mx-auto size-10 text-primary/70" /><audio className="viewer-audio" controls src={loadedUrl ?? undefined} /></div></div>
    }
    if (currentPayload.kind === 'code' && currentPayload.editable) {
      return <div ref={editorHostRef} className="viewer-code-editor" />
    }
    return <div className="viewer-scroll"><pre className="viewer-raw">{content}</pre></div>
  }

  return (
    <div ref={rootRef} data-theme={theme?.mode ?? 'dark'} className="viewer-root w-full h-full min-h-0 flex flex-col text-xs">
      <Toolbar
        payload={currentPayload ?? normalizeViewerPayload({ filename: 'Viewer', kind: 'raw' })!}
        dirty={dirty}
        loading={loading}
        onCopy={() => copyContent().catch(() => {})}
        onDownload={downloadContent}
        onRefresh={() => loadPayload().catch(() => {})}
        onClose={() => window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'close' } }))}
      />
      <div className="viewer-body">{renderBody()}</div>
      <StatusBar
        payload={currentPayload}
        status={status}
        error={error}
        dirty={dirty}
        loading={loading}
        contentSize={byteLength(content)}
      />
    </div>
  )
}

export const viewerLaunchSchema: PaneLaunchSchema = {
  fields: [
    { type: 'select', key: 'kind', label: 'Viewer type', description: 'What to display', value: 'code', options: [{ value: 'image', label: 'Image' }, { value: 'audio', label: 'Audio' }, { value: 'code', label: 'Code' }, { value: 'raw', label: 'Raw data' }], onChange: () => {} },
    { type: 'text', key: 'url', label: 'URL', description: 'Remote URL or data URL', value: '', placeholder: 'https://…', onChange: () => {} },
    { type: 'text', key: 'data', label: 'Inline data', description: 'Text or base64 payload', value: '', placeholder: 'Optional inline content', onChange: () => {} },
    { type: 'text', key: 'filename', label: 'Filename', description: 'Display and download name', value: 'untitled', placeholder: 'example.ts', onChange: () => {} },
    { type: 'text', key: 'language', label: 'Language', description: 'CodeMirror language (optional)', value: '', placeholder: 'typescript', onChange: () => {} },
  ],
}

export function register(): void {
  paneRegistry.register({
    kind: 'viewer',
    title: 'Viewer',
    description: 'View images and file contents in a clean full-window viewer',
    icon: ({ className }: { className?: string }) => <ImageIcon className={className} />,
    component: ViewerPane,
    launchSchema: viewerLaunchSchema,
    contextMenuActions: (paneId: number) => [
      { label: 'Copy content', shortcut: '⌘C', action: () => window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'copy' } })) },
      { label: 'Download', action: () => window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'download' } })) },
      { label: 'Reload', action: () => window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'reload' } })) },
    ],
    registerBindings() {
      return [{
        id: 'new-viewer',
        keys: [{ key: 'v', meta: true, shift: true }],
        description: 'New Viewer pane',
        action: () => window.dispatchEvent(new CustomEvent('pane:new-tile', { detail: { kind: 'viewer' } })),
      }]
    },
  })
}

export function unregister(): void { paneRegistry.unregister('viewer') }
