import { useState } from 'react'
import { Settings, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { presetApi } from '@/lib/api'
import { SettingsSection } from '../settings/shared'
import { LoadingIndicator } from '@/components/loading-indicator'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useToast } from '@/components/toast-provider'

interface PresetsPanelProps {
  onNavigateToWorkspaces?: () => void
}

export function PresetsPanel({ onNavigateToWorkspaces }: PresetsPanelProps) {
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  const { data: presets = [], isLoading } = useQuery({
    queryKey: ['presets'],
    queryFn: () => presetApi.list(),
  })

  const loadMutation = useMutation({
    mutationFn: (name: string) => presetApi.load(name),
    onSuccess: () => {
      showToast({ title: 'Preset loaded', description: 'New workspace created from preset', status: 'success' })
      queryClient.invalidateQueries({ queryKey: ['workspaces'] })
    },
    onError: (e: any) => {
      showToast({
        title: 'Failed to load preset',
        description: e?.message || 'Could not load preset',
        status: 'error',
      })
    },
  })

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await presetApi.delete(deleteTarget)
      showToast({ title: 'Preset deleted', description: `"${deleteTarget}" has been removed`, status: 'success' })
      queryClient.invalidateQueries({ queryKey: ['presets'] })
      setDeleteTarget(null)
    } catch (e: any) {
      showToast({
        title: 'Failed to delete preset',
        description: e?.message || 'Could not delete preset',
        status: 'error',
      })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <SettingsSection title="PRESETS" loading={isLoading}>
      {presets.length === 0 ? (
        <p className="text-xs text-muted-foreground p-2">No presets found.</p>
      ) : (
        <div className="space-y-1">
          {presets.map((preset) => (
            <div key={preset} className="flex items-center justify-between px-2 py-2 hover:bg-accent/50 rounded-lg">
              <span className="text-xs font-medium text-foreground">{preset}</span>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => loadMutation.mutate(preset)}
                  disabled={loadMutation.isPending}
                  className="h-7 text-xs"
                >
                  {loadMutation.isPending ? (
                    <LoadingIndicator size="sm" className="mr-1" />
                  ) : (
                    <Settings className="size-3 mr-1" />
                  )}
                  Load
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => setDeleteTarget(preset)}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-3" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete preset?</DialogTitle>
            <DialogDescription>
              This will permanently delete the preset "{deleteTarget}". This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
              {deleting ? <LoadingIndicator size="sm" className="mr-1" /> : null}
              {deleting ? 'Deleting...' : 'Delete'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingsSection>
  )
}
