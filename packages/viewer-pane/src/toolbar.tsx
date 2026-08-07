import { Copy, Download, FileCode2, RefreshCw, X } from 'lucide-react'
import type { NormalizedViewerPayload } from './types'

interface ToolbarProps {
  payload: NormalizedViewerPayload
  dirty: boolean
  loading: boolean
  onCopy: () => void
  onDownload: () => void
  onRefresh: () => void
  onClose: () => void
}

export function Toolbar({ payload, dirty, loading, onCopy, onDownload, onRefresh, onClose }: ToolbarProps) {
  return (
    <div className="viewer-toolbar">
      <div className="viewer-title min-w-0">
        <FileCode2 className="size-4 shrink-0 text-primary" />
        <span className="truncate" title={payload.filename}>{payload.title}</span>
        {dirty && <span className="viewer-dirty" title="Unsaved local changes">●</span>}
      </div>
      <div className="viewer-actions">
        <button type="button" className="viewer-button" onClick={onCopy} title="Copy content">
          <Copy className="size-3.5" />
          <span>Copy</span>
        </button>
        <button type="button" className="viewer-button" onClick={onDownload} title="Download content">
          <Download className="size-3.5" />
          <span>Download</span>
        </button>
        <button type="button" className="viewer-icon-button" onClick={onRefresh} disabled={loading} title="Reload source">
          <RefreshCw className={loading ? 'size-4 animate-spin' : 'size-4'} />
        </button>
        <button type="button" className="viewer-icon-button" onClick={onClose} title="Close viewer">
          <X className="size-4" />
        </button>
      </div>
    </div>
  )
}
