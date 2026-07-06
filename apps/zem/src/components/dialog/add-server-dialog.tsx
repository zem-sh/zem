import { useState, useCallback, useEffect, useRef } from 'react'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel } from '@/components/ui/field'
import { useServerStore } from '@/store/server-store'
import { createClient } from '@/lib/connect-client'

interface AddServerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onServerAdded?: (serverId: string) => void
}

export function AddServerDialog({ open, onOpenChange, onServerAdded }: AddServerDialogProps) {
  const [name, setName] = useState('')
  const [address, setAddress] = useState('http://127.0.0.1:50051')
  const [uuid, setUuid] = useState('')
  const [isConnecting, setIsConnecting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)

  const { addServer, setActiveServer } = useServerStore()

  useEffect(() => {
    if (open) {
      setName('')
      setAddress('http://127.0.0.1:50051')
      setUuid('')
      setError(null)
      setTimeout(() => {
        nameRef.current?.focus()
      }, 0)
    }
  }, [open])

  const handleConnect = useCallback(async () => {
    if (!name.trim() || !address.trim() || !uuid.trim()) {
      setError('Name, address, and UUID are required')
      return
    }

    setIsConnecting(true)
    setError(null)

    try {
      createClient(address.trim())

      const serverId = addServer({
        name: name.trim(),
        address: address.trim(),
        uuid: uuid.trim(),
        isLocal: address.includes('127.0.0.1') || address.includes('localhost'),
      })

      setActiveServer(serverId)
      onOpenChange(false)
      onServerAdded?.(serverId)
    } catch (e) {
      console.error('Failed to connect:', e)
      setError('Failed to connect to server. Please check the address.')
    } finally {
      setIsConnecting(false)
    }
  }, [name, address, uuid, addServer, setActiveServer, onOpenChange, onServerAdded])

  const handleCancel = useCallback(() => {
    onOpenChange(false)
  }, [onOpenChange])

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleCancel() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-sm">
        <DialogTitle>Add Server</DialogTitle>

        <Field>
          <FieldLabel>Server Name</FieldLabel>
          <Input
            ref={nameRef}
            placeholder="My Server"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleConnect() }}
          />
        </Field>

        <Field>
          <FieldLabel>Address</FieldLabel>
          <Input
            placeholder="http://127.0.0.1:50051"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleConnect() }}
          />
        </Field>

        <Field>
          <FieldLabel>User UUID</FieldLabel>
          <Input
            placeholder="Enter your user UUID"
            value={uuid}
            onChange={(e) => setUuid(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleConnect() }}
          />
        </Field>

        {error && (
          <div className="text-sm text-destructive bg-destructive/10 p-2 rounded">
            {error}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" className="flex-1" onClick={handleCancel} disabled={isConnecting}>
            Cancel
          </Button>
          <Button
            onClick={handleConnect}
            className="flex-1"
            disabled={isConnecting || !name.trim() || !address.trim() || !uuid.trim()}
          >
            {isConnecting ? 'Connecting...' : 'Connect'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
