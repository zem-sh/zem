import { useState } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import { Download01Icon, TrashIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { DialogSection } from '../shared'
import { apiFetch, apiPost } from '@/lib/api-client'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useToast } from '@/components/toast-provider'
import { LoadingIndicator } from '@/components/loading-indicator'

interface DatabaseInfo {
  path: string
  size_mb: number
  tables: { name: string; rows: number }[]
  migration_version: number
}

export function DatabasePanel() {
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const [exporting, setExporting] = useState(false)
  const [cleaning, setCleaning] = useState(false)

  const { data: info, isLoading } = useQuery({
    queryKey: ['database-info'],
    queryFn: async () => {
      const res = await apiFetch<{ data: DatabaseInfo }>('/api/admin/database')
      return res.data
    },
    staleTime: 30_000,
  })

  const handleExport = async () => {
    setExporting(true)
    try {
      const res = await apiFetch<{ data: { path: string } }>('/api/admin/database/export')
      showToast({ title: 'Database exported', description: `Saved to ${res.data.path}`, status: 'success' })
    } catch (e: any) {
      showToast({
        title: 'Export failed',
        description: e?.message || 'Could not export database',
        status: 'error',
      })
    } finally {
      setExporting(false)
    }
  }

  const handleCleanup = async () => {
    setCleaning(true)
    try {
      const res = await apiPost<{ data: { deleted: number } }>('/api/admin/database/cleanup', {})
      showToast({ title: 'Cleanup complete', description: `Deleted ${res.data.deleted} old addon data rows`, status: 'success' })
      queryClient.invalidateQueries({ queryKey: ['database-info'] })
    } catch (e: any) {
      showToast({
        title: 'Cleanup failed',
        description: e?.message || 'Could not cleanup database',
        status: 'error',
      })
    } finally {
      setCleaning(false)
    }
  }

  return (
    <DialogSection
      title="DATABASE"
      loading={isLoading}
      actions={
        <>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleExport}
            disabled={exporting}
            className="h-7 text-xs"
          >
            {exporting ? <LoadingIndicator size="sm" className="mr-1" /> : <HugeiconsIcon icon={Download01Icon} className="size-3 mr-1" />}
            Export
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleCleanup}
            disabled={cleaning}
            className="h-7 text-xs"
          >
            {cleaning ? <LoadingIndicator size="sm" className="mr-1" /> : <HugeiconsIcon icon={TrashIcon} className="size-3 mr-1" />}
            Cleanup
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {info && (
          <div className="space-y-1">
            <div className="flex items-center justify-between px-2 py-1.5">
              <span className="text-xs text-muted-foreground">Path</span>
              <span className="text-xs font-mono text-foreground truncate max-w-[200px]">{info.path}</span>
            </div>
            <div className="flex items-center justify-between px-2 py-1.5">
              <span className="text-xs text-muted-foreground">Size</span>
              <span className="text-xs font-mono text-foreground">{info.size_mb.toFixed(2)} MB</span>
            </div>
            <div className="flex items-center justify-between px-2 py-1.5">
              <span className="text-xs text-muted-foreground">Migration Version</span>
              <span className="text-xs font-mono text-foreground">{info.migration_version}</span>
            </div>
          </div>
        )}

        {info?.tables && info.tables.length > 0 && (
          <div>
            <h3 className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-2">Tables</h3>
            <div className="space-y-1">
              {info.tables.map((table) => (
                <div key={table.name} className="flex items-center justify-between px-2 py-1.5">
                  <span className="text-xs text-foreground">{table.name}</span>
                  <span className="text-[10px] text-muted-foreground font-mono">{table.rows.toLocaleString()} rows</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </DialogSection>
  )
}
