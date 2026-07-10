import { useState, useCallback, useEffect, useRef } from 'react'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel } from '@/components/ui/field'
import { useConnectionStore, type ServerConfig } from '@/store/connection-store'

interface EditServerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  server: ServerConfig | null
}

export function EditServerDialog({ open, onOpenChange, server }: EditServerDialogProps) {
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [uuid, setUuid] = useState('')
  const [error, setError] = useState<string | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)

  const { updateServer } = useConnectionStore()

  useEffect(() => {
    if (open && server) {
      setName(server.name)
      setAddress(server.address)
      setUuid(server.uuid)
      setError(null)
      setTimeout(() => {
        nameRef.current?.focus()
      }, 0)
    }
  }, [open, server])

  const handleSave = useCallback(() => {
    if (!server) return
    if (!name.trim() || !address.trim() || !uuid.trim()) {
      setError('Name, address, and UUID are required')
      return
    }

    updateServer(server.id, {
      name: name.trim(),
      address: address.trim(),
      uuid: uuid.trim(),
      isLocal: address.includes('127.0.0.1') || address.includes('localhost'),
    })

    onOpenChange(false)
  }, [server, name, address, uuid, updateServer, onOpenChange])

  const handleCancel = useCallback(() => {
    onOpenChange(false)
  }, [onOpenChange])

  if (!server) return null

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleCancel() }}>
      <DialogContent showCloseButton={false}>
        <DialogTitle>Edit Server</DialogTitle>

        <Field>
          <FieldLabel>Name</FieldLabel>
          <Input
            ref={nameRef}
            placeholder="My Server"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleSave() }}
          />
        </Field>

        <Field>
          <FieldLabel>Address</FieldLabel>
          <Input
            placeholder="http://127.0.0.1:50051"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleSave() }}
          />
        </Field>

        <Field>
          <FieldLabel>User UUID</FieldLabel>
          <Input
            placeholder="Enter your user UUID"
            value={uuid}
            onChange={(e) => setUuid(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleSave() }}
          />
        </Field>

        {error && (
          <div className="text-sm text-destructive bg-destructive/10 p-2 rounded">
            {error}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" className="flex-1" onClick={handleCancel}>
            Cancel
          </Button>
          <Button
            onClick={handleSave}
            className="flex-1"
            disabled={!name.trim() || !address.trim() || !uuid.trim()}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
