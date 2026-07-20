import { useState, useCallback, useEffect, useRef } from 'react'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel } from '@/components/ui/field'
import { createProject } from '@/lib/queries'

interface CreateProjectDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultName?: string
}

export function CreateProjectDialog({ open, onOpenChange, defaultName }: CreateProjectDialogProps) {
  const [name, setName] = useState(defaultName ?? '')
  const [creating, setCreating] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) {
      setName(defaultName ?? '')
      setCreating(false)
      setTimeout(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      }, 0)
    }
  }, [open, defaultName])

  const handleCreate = useCallback(async () => {
    const projectName = name.trim()
    if (!projectName) return
    setCreating(true)
    try {
      await createProject(projectName)
      onOpenChange(false)
    } catch {
      setCreating(false)
    }
  }, [name, onOpenChange])

  const handleQuickProject = useCallback(async () => {
    setCreating(true)
    try {
      await createProject(defaultName ?? 'Untitled')
      onOpenChange(false)
    } catch {
      setCreating(false)
    }
  }, [defaultName, onOpenChange])

  const handleCancel = useCallback(() => {
    onOpenChange(false)
  }, [onOpenChange])

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleCancel() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-sm">
        <DialogTitle>Create Project</DialogTitle>
        <Field>
          <FieldLabel>Project Name</FieldLabel>
          <Input
            ref={inputRef}
            placeholder="Untitled"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleCreate() }}
          />
        </Field>
        <Button variant="secondary" onClick={handleQuickProject} disabled={creating}>
          Quick Project
        </Button>
        <DialogFooter>
          <Button variant="outline" className="flex-1" onClick={handleCancel} disabled={creating}>Cancel</Button>
          <Button onClick={handleCreate} className="flex-1" disabled={!name.trim() || creating}>Create</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
