import { useState, useCallback, useEffect, useRef } from 'react'
import { useForm } from '@tanstack/react-form'
import { z } from 'zod'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel, FieldError } from '@/components/ui/field'
import { useConnectionStore, type ServerConfig } from '@/store/connection-store'
import { setBaseUrl, setCurrentUserUuid } from '@/lib/api-client'
import { useToast } from '@/components/toast-provider'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const serverSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  address: z
    .string()
    .min(1, 'Address is required')
    .url('Must be a valid URL')
    .refine(
      (url) => url.startsWith('http://') || url.startsWith('https://'),
      'Must start with http:// or https://'
    ),
  uuid: z
    .string()
    .min(1, 'UUID is required')
    .regex(UUID_REGEX, 'Must be a valid UUID format (e.g. 550e8400-e29b-41d4-a716-446655440000)'),
})

type ServerFormValues = z.infer<typeof serverSchema>

function validateForm(values: { name: string; address: string; uuid: string }) {
  return (
    serverSchema.shape.name.safeParse(values.name).success &&
    serverSchema.shape.address.safeParse(values.address).success &&
    serverSchema.shape.uuid.safeParse(values.uuid).success
  )
}

interface ServerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  server?: ServerConfig | null
  onServerAdded?: (serverId: string) => void
}

export function ServerDialog({ open, onOpenChange, server, onServerAdded }: ServerDialogProps) {
  const isEdit = !!server
  const [isConnecting, setIsConnecting] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)
  const { showToast } = useToast()
  const { addServer, setActiveServer, updateServer } = useConnectionStore()

  const form = useForm({
    defaultValues: {
      name: '',
      address: 'http://127.0.0.1:50051',
      uuid: '',
    } as ServerFormValues,
    validators: {
      onChange: ({ value }) => {
        const result = serverSchema.safeParse(value)
        if (result.success) return undefined
        return result.error.errors[0]?.message
      },
    },
    onSubmit: async ({ value }) => {
      await handleSubmit(value)
    },
  })

  useEffect(() => {
    if (open) {
      if (server) {
        form.reset({
          name: server.name,
          address: server.address,
          uuid: server.uuid,
        })
      } else {
        form.reset()
      }
      setTimeout(() => {
        nameRef.current?.focus()
      }, 0)
    }
  }, [open, server])

  const validateServer = async (
    serverAddress: string,
    userUuid: string
  ): Promise<{ valid: boolean; error?: string }> => {
    try {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 5000)

      const res = await fetch(`${serverAddress}/api/user/info`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'X-User-UUID': userUuid,
        },
        signal: controller.signal,
      })

      clearTimeout(timeout)

      if (!res.ok) {
        if (res.status === 401) {
          return { valid: false, error: 'Invalid user UUID. Please check your UUID and try again.' }
        }
        if (res.status === 403) {
          return { valid: false, error: 'Access denied. Your UUID is not authorized for this server.' }
        }
        return { valid: false, error: `Server returned error ${res.status}. Please check the address.` }
      }

      const data = await res.json()
      if (!data?.data?.uuid) {
        return { valid: false, error: 'Invalid server response. Please check the address.' }
      }

      return { valid: true }
    } catch (e: any) {
      console.error('[validateServer] fetch error:', e)
      if (e?.name === 'AbortError') {
        return { valid: false, error: 'Connection timed out. Please check the server address.' }
      }
      return { valid: false, error: `Cannot connect to server: ${e?.message || 'Unknown error'}` }
    }
  }

  const handleSubmit = useCallback(
    async (values: ServerFormValues) => {
      setIsConnecting(true)

      try {
        const validation = await validateServer(values.address, values.uuid)

        if (!validation.valid) {
          showToast({
            title: 'Connection Failed',
            description: validation.error || 'Failed to validate server',
            status: 'error',
          })
          setIsConnecting(false)
          return
        }

        if (isEdit && server) {
          updateServer(server.id, {
            name: values.name,
            address: values.address,
            uuid: values.uuid,
            isLocal: values.address.includes('127.0.0.1') || values.address.includes('localhost'),
          })
        } else {
          setBaseUrl(values.address)
          setCurrentUserUuid(values.uuid)

          const serverId = addServer({
            name: values.name,
            address: values.address,
            uuid: values.uuid,
            isLocal: values.address.includes('127.0.0.1') || values.address.includes('localhost'),
          })

          setActiveServer(serverId)
          onServerAdded?.(serverId)
        }

        onOpenChange(false)
      } catch (e) {
        console.error('Failed to connect:', e)
        showToast({
          title: 'Connection Failed',
          description: 'Failed to connect to server. Please check the address.',
          status: 'error',
        })
      } finally {
        setIsConnecting(false)
      }
    },
    [isEdit, server, addServer, setActiveServer, updateServer, onOpenChange, onServerAdded, showToast]
  )

  const handleCancel = useCallback(() => {
    onOpenChange(false)
  }, [onOpenChange])

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleCancel() }}>
      <DialogContent showCloseButton={false}>
        <DialogTitle>{isEdit ? 'Edit Server' : 'Add Server'}</DialogTitle>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            e.stopPropagation()
          }}
          className="space-y-4"
        >
          <Field orientation="vertical">
            <FieldLabel>Name</FieldLabel>
            <form.Field
              name="name"
              children={(field) => (
                <>
                  <Input
                    ref={nameRef}
                    placeholder="My Server"
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') form.handleSubmit()
                    }}
                    aria-invalid={field.state.meta.errors.length > 0}
                  />
                  <FieldError errors={field.state.meta.errors.map(e => ({ message: e }))} />
                </>
              )}
            />
          </Field>

          <Field orientation="vertical">
            <FieldLabel>Address</FieldLabel>
            <form.Field
              name="address"
              children={(field) => (
                <>
                  <Input
                    placeholder="http://127.0.0.1:50051"
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') form.handleSubmit()
                    }}
                    aria-invalid={field.state.meta.errors.length > 0}
                  />
                  <FieldError errors={field.state.meta.errors.map(e => ({ message: e }))} />
                </>
              )}
            />
          </Field>

          <Field orientation="vertical">
            <FieldLabel>User</FieldLabel>
            <form.Field
              name="uuid"
              children={(field) => (
                <>
                  <Input
                    placeholder="550e8400-e29b-41d4-a716-446655440000"
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') form.handleSubmit()
                    }}
                    aria-invalid={field.state.meta.errors.length > 0}
                  />
                  <FieldError errors={field.state.meta.errors.map(e => ({ message: e }))} />
                </>
              )}
            />
          </Field>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={handleCancel}
              disabled={isConnecting}
            >
              Cancel
            </Button>
            <form.Subscribe
              selector={(state) => state.values}
              children={(values) => (
                <Button
                  type="button"
                  className="flex-1"
                  disabled={isConnecting || !validateForm(values)}
                  onClick={() => handleSubmit(values)}
                >
                  {isConnecting ? 'Validating...' : isEdit ? 'Save' : 'Connect'}
                </Button>
              )}
            />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
