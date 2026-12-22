import { useState } from 'react'
import { Download01Icon, TrashIcon } from '@hugeicons/core-free-icons'
import { DialogSection, DialogRow, DialogSeparator } from '../shared'
import { apiFetch, apiPost } from '@/lib/api-client'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useToast } from '@/components/toast-provider'
import { LoadingIndicator } from '@/components/loading-indicator'
import { Button, Icon } from '@zem-sh/ui'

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
      itemId="admin-database"
      firstSection
      loading={isLoading}
      actions={
        <>
          <Button
            variant="ghost"
            onClick={handleExport}
            disabled={exporting}
          >
            {exporting ? <LoadingIndicator size="sm" className="mr-1" /> : <Icon icon={Download01Icon} size="lg" className="mr-1" />}
            Export
          </Button>
          <Button
            variant="ghost"
            onClick={handleCleanup}
            disabled={cleaning}
          >
            {cleaning ? <LoadingIndicator size="sm" className="mr-1" /> : <Icon icon={TrashIcon} size="lg" className="mr-1" />}
            Cleanup
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        {info && (
          <div>
            {[
              { label: 'Path', value: info.path, itemId: 'admin-database-path' },
              { label: 'Size', value: `${info.size_mb.toFixed(2)} MB`, itemId: 'admin-database-size' },
              { label: 'Migration Version', value: String(info.migration_version), itemId: 'admin-database-migration' },
            ].map((item, index) => (
              <div key={item.label}>
                {index > 0 && <DialogSeparator />}
                <DialogRow label={item.label} itemId={item.itemId}>
                  <span className="max-w-[200px] truncate font-mono text-xs text-foreground">{item.value}</span>
                </DialogRow>
              </div>
            ))}
          </div>
        )}

        {info?.tables && info.tables.length > 0 && (
          <div data-dialog-item="admin-database-tables">
            <h3 className="mb-1 px-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Tables</h3>
            <div className="space-y-0.5 rounded-lg bg-muted p-1">
              {info.tables.map((table) => (
                <div key={table.name} className="flex items-center justify-between rounded-md px-2 py-1.5">
                  <span className="text-xs text-foreground">{table.name}</span>
                  <span className="font-mono text-[10px] text-muted-foreground">{table.rows.toLocaleString()} rows</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </DialogSection>
  )
}
