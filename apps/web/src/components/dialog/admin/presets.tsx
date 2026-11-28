import { useState } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import { ArrowLeft01Icon, PlusIcon, Settings01Icon, TrashIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { presetApi } from '@/lib/api'
import { DialogSection } from '../shared'
import { LoadingIndicator } from '@/components/loading-indicator'
import { CodeEditor } from '@/components/ui/code-editor'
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

const DEFAULT_PRESET_TEMPLATE = `[preset]
id = "my-preset"
name = "My Preset"
version = "1.0.0"
description = ""
author = ""

[sessions]
# Add session configurations here

[tabs]
# Add tab configurations here

[panes]
# Add pane configurations here
`

export function PresetsPanel() {
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const [newPresetContent, setNewPresetContent] = useState(DEFAULT_PRESET_TEMPLATE)
  const [creating, setCreating] = useState(false)

  const { data: presets = [], isLoading } = useQuery({
    queryKey: ['presets'],
    queryFn: () => presetApi.list(),
  })

  const loadMutation = useMutation({
    mutationFn: (name: string) => presetApi.load(name),
    onSuccess: () => {
      showToast({ title: 'Preset loaded', description: 'New session created from preset', status: 'success' })
      queryClient.invalidateQueries({ queryKey: ['sessions'] })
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

  const handleCreate = async () => {
    // Extract preset name from TOML content
    const idMatch = newPresetContent.match(/^id\s*=\s*"([^"]+)"/m)
    if (!idMatch) {
      showToast({
        title: 'Invalid TOML',
        description: 'Could not find preset id in TOML configuration',
        status: 'error',
      })
      return
    }
    const presetName = idMatch[1]

    setCreating(true)
    try {
      await presetApi.create(presetName, newPresetContent)
      showToast({ title: 'Preset created', description: `"${presetName}" has been created`, status: 'success' })
      queryClient.invalidateQueries({ queryKey: ['presets'] })
      setIsCreating(false)
      setNewPresetContent(DEFAULT_PRESET_TEMPLATE)
    } catch (e: any) {
      showToast({
        title: 'Failed to create preset',
        description: e?.message || 'Could not create preset',
        status: 'error',
      })
    } finally {
      setCreating(false)
    }
  }

  const handleCancel = () => {
    setIsCreating(false)
    setNewPresetContent(DEFAULT_PRESET_TEMPLATE)
  }

  if (isCreating) {
    return (
      <DialogSection
        title="CREATE PRESET"
        fullHeight
      actions={
        <>
          <Button
            variant="ghost"
            onClick={handleCancel}
            disabled={creating}
          >
            <HugeiconsIcon icon={ArrowLeft01Icon} className="size-3.5 mr-1" />
            Back
          </Button>
          <Button
            onClick={handleCreate}
            disabled={creating}
          >
            {creating ? <LoadingIndicator size="sm" className="mr-1" /> : null}
            {creating ? 'Saving...' : 'Save'}
          </Button>
        </>
      }
      >
        <CodeEditor
          value={newPresetContent}
          onChange={setNewPresetContent}
          fullHeight
        />
      </DialogSection>
    )
  }

  return (
    <DialogSection
      title="PRESETS"
      loading={isLoading}
      actions={
        <Button
          variant="ghost"
          onClick={() => setIsCreating(true)}
        >
          <HugeiconsIcon icon={PlusIcon} className="size-3.5 mr-1" />
          Add Preset
        </Button>
      }
    >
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
                    <HugeiconsIcon icon={Settings01Icon} className="size-3 mr-1" />
                  )}
                  Load
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => setDeleteTarget(preset)}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <HugeiconsIcon icon={TrashIcon} className="size-3" />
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
    </DialogSection>
  )
}
