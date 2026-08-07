import { AlertCircle, Check, CircleDot, FileText, HardDrive, LoaderCircle } from 'lucide-react'
import type { NormalizedViewerPayload } from './types'

interface StatusBarProps {
  payload: NormalizedViewerPayload | null
  status: string
  error: string | null
  dirty: boolean
  loading: boolean
  contentSize: number
}

export function StatusBar({ payload, status, error, dirty, loading, contentSize }: StatusBarProps) {
  return (
    <div className="viewer-status-bar">
      <div className="viewer-status-group">
        <span className="viewer-pill"><FileText className="size-3.5" />{payload?.kind ?? 'viewer'}</span>
        {payload?.language && payload.kind === 'code' && <span className="viewer-pill"><CircleDot className="size-3.5 text-primary" />{payload.language}</span>}
        <span className="viewer-pill"><HardDrive className="size-3.5" />{contentSize.toLocaleString()} bytes</span>
        {dirty && <span className="viewer-pill text-yellow-400">Unsaved changes</span>}
      </div>
      <span className="viewer-status-message" title={error ?? status}>
        {loading ? <LoaderCircle className="size-3.5 animate-spin" /> : error ? <AlertCircle className="size-3.5 text-red-400" /> : <Check className="size-3.5 text-green-400" />}
        {error ?? status}
      </span>
    </div>
  )
}
