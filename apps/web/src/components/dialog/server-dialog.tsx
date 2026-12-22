import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { useForm } from '@tanstack/react-form'
import { z } from 'zod'
import {
  useConnectionStore,
  type ServerConfig,
  addHostServerConnection,
  removeServerConnection,
} from '@/store/connection-store'
import { isHostOwned } from '@/lib/connections-bridge'
import { setBaseUrl, setCurrentUserUuid, registerServerCredentials, setDefaultServerId, apiBaseUrl } from '@/lib/api-client'
import { useToast } from '@/components/toast-provider'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
  Button,
  Input,
  Field,
  FieldLabel,
  FieldError,
} from '@zem-sh/ui'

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
  code: z.string().optional(),
  token: z.string().optional(),
})

type ServerFormValues = z.infer<typeof serverSchema>

/**
 * Loopback is the whole of what makes a connection credential-free: the server
 * sees the socket came from its own machine and answers as its owner.
 */
function isLocalAddress(address: string): boolean {
  try {
    const host = new URL(address).hostname
    return host === '127.0.0.1' || host === 'localhost' || host === '::1'
  } catch {
    return false
  }
}

/** A `*.ts.net` name is Tailscale Serve, which authenticates the caller itself. */
function isTailnetAddress(address: string): boolean {
  try {
    return new URL(address).hostname.endsWith('.ts.net')
  } catch {
    return false
  }
}

interface Validation {
  valid: boolean
  error?: string
}

/**
 * Ask the server who we are. This both proves reachability and, for a remote
 * server, proves the credential — there is no separate "user UUID" to check.
 */
async function probe(address: string, token?: string): Promise<Validation & { transport?: string; username?: string }> {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 5000)

    const res = await fetch(`${address}/api/auth/whoami`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: controller.signal,
    })

    clearTimeout(timeout)

    if (res.status === 401) {
      return {
        valid: false,
        error: isLocalAddress(address)
          ? 'The server did not recognise this machine. Check the port, and that this is a zem server.'
          : 'This server needs a pairing code. Run `zem pair` there, then enter the code.',
      }
    }
    if (res.status === 403) {
      return {
        valid: false,
        error: 'The server refused this connection. Your tailnet login may not be approved yet — ask the owner to approve it.',
      }
    }
    if (res.status === 421) {
      return { valid: false, error: 'The server is not configured to answer at this address.' }
    }
    if (!res.ok) {
      return { valid: false, error: `Server returned ${res.status}. Check the address.` }
    }

    const body = await res.json().catch(() => null)
    const data = body?.data
    if (!data?.username) {
      return { valid: false, error: 'Not a zem server (unexpected response).' }
    }
    return { valid: true, transport: data.transport, username: data.username }
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') {
      return { valid: false, error: 'Connection timed out. Check the address.' }
    }
    return { valid: false, error: `Cannot reach the server: ${(e as Error)?.message || 'unknown error'}` }
  }
}

/** Redeem a pairing code for a durable bearer token. */
async function redeem(address: string, code: string, label: string): Promise<{ token?: string; error?: string }> {
  try {
    const res = await fetch(`${address}/api/auth/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, label }),
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      // The server's message is specific (expired / already used / needs
      // Tailscale), so pass it through rather than inventing one.
      return { error: text || `Pairing failed (${res.status}).` }
    }
    const body = await res.json().catch(() => null)
    const token = body?.data?.token
    return token ? { token } : { error: 'The server did not return a token.' }
  } catch (e) {
    return { error: `Cannot reach the server: ${(e as Error)?.message || 'unknown error'}` }
  }
}

/** Form validators here return a plain string; normalise anything else. */
function messageOf(error: unknown): { message?: string } {
  if (typeof error === 'string') return { message: error }
  if (error && typeof error === 'object' && 'message' in error) {
    return { message: String((error as { message: unknown }).message) }
  }
  return {}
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
      code: '',
      token: '',
    } as ServerFormValues,
    validators: {
      onChange: ({ value }) => {
        const result = serverSchema.safeParse(value)
        if (result.success) return undefined
        return result.error.issues[0]?.message
      },
    },
    onSubmit: async ({ value }) => {
      await handleSubmit(value)
    },
  })

  const [address, setAddress] = useState('http://127.0.0.1:50051')
  const local = isLocalAddress(address)
  const tailnet = isTailnetAddress(address)

  const hint = useMemo(() => {
    if (local) return undefined
    if (tailnet) return 'A Tailscale address. You can pair with a code, and the server will also know your tailnet login.'
    return 'A network address. Pair with a code from `zem pair` to get a revocable token.'
  }, [local, tailnet])

  useEffect(() => {
    if (open) {
      if (server) {
        form.reset({
          name: server.name,
          address: server.address,
          code: '',
          token: server.token ?? '',
        })
        setAddress(server.address)
      } else {
        form.reset()
        setAddress('http://127.0.0.1:50051')
      }
      setTimeout(() => {
        nameRef.current?.focus()
      }, 0)
    }
    // form is stable enough for this purpose; re-running on it would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, server])

  const handleSubmit = useCallback(
    async (values: ServerFormValues) => {
      setIsConnecting(true)
      const address = values.address.replace(/\/$/, '')

      try {
        if (isHostOwned()) {
          // The host owns the list and the credential: it redeems a pairing code
          // itself and keeps the token, so this page never sees one and has
          // nothing to probe with. An edit that moves the server is a removal
          // plus an add, because the host keys entries by address.
          if (isEdit && server && server.address !== address) {
            await removeServerConnection(server.id)
          }
          await addHostServerConnection({
            name: values.name,
            address,
            code: values.code?.trim() || undefined,
            label: 'zem web app',
          })
          onOpenChange(false)
          return
        }

        // Editing a connection keeps its token unless a new code is entered.
        let token = isEdit ? (values.token || server?.token) : values.token
        let paired = false

        if (!isEdit && !local && values.code?.trim()) {
          const result = await redeem(address, values.code.trim(), 'zem web app')
          if (result.error || !result.token) {
            showToast({ title: 'Pairing Failed', description: result.error, status: 'error' })
            setIsConnecting(false)
            return
          }
          token = result.token
          paired = true
        }

        // Prove the connection before storing it. A local server needs nothing;
        // a remote one is checked with the token we just obtained.
        const check = await probe(address, local ? undefined : token || undefined)
        if (!check.valid) {
          showToast({
            title: 'Connection Failed',
            description: check.error || 'Failed to validate server',
            status: 'error',
          })
          setIsConnecting(false)
          return
        }

        if (isEdit && server) {
          updateServer(server.id, {
            name: values.name,
            address,
            token: local ? undefined : token || undefined,
            isLocal: local,
            transport: check.transport,
          })
        } else {
          // Register before adding so the first requests after this point —
          // including the pane catalog load — carry the right credential.
          const base = apiBaseUrl(address)
          setBaseUrl(base)
          const serverId = addServer({
            name: values.name,
            address,
            token: local ? undefined : token || undefined,
            // Filled in by ServerLoader from `/api/auth/whoami` once connected.
            uuid: '',
            isLocal: local,
            transport: check.transport,
          })
          registerServerCredentials(serverId, base, { token: local ? undefined : token })
          setDefaultServerId(serverId)
          setCurrentUserUuid('')
          setActiveServer(serverId)
          onServerAdded?.(serverId)
        }

        if (paired) {
          showToast({
            title: 'Paired',
            description: `Connected to ${address} as ${check.username ?? 'your account'}.`,
            status: 'success',
          })
        }
        onOpenChange(false)
      } catch (e) {
        console.error('Failed to connect:', e)
        showToast({
          title: 'Connection Failed',
          // The host's own message is specific — a pairing code is needed, that
          // address is malformed — so it is shown rather than replaced.
          description:
            (e as Error)?.message || 'Failed to connect to server. Please check the address.',
          status: 'error',
        })
      } finally {
        setIsConnecting(false)
      }
    },
    [isEdit, server, local, addServer, setActiveServer, updateServer, onOpenChange, onServerAdded, showToast]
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
                  <FieldError errors={field.state.meta.errors.map(messageOf)} />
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
                    onChange={(e) => {
                      field.handleChange(e.target.value)
                      setAddress(e.target.value)
                    }}
                    onBlur={field.handleBlur}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') form.handleSubmit()
                    }}
                    aria-invalid={field.state.meta.errors.length > 0}
                  />
                  <FieldError errors={field.state.meta.errors.map(messageOf)} />
                  {hint && (
                    <p className="text-[11px] leading-snug text-muted-foreground">{hint}</p>
                  )}
                </>
              )}
            />
          </Field>

          {!local && (
            <>
              <Field orientation="vertical">
                <FieldLabel>Pairing code</FieldLabel>
                <form.Field
                  name="code"
                  children={(field) => (
                    <>
                      <Input
                        placeholder="ABCDE-FGHIJ"
                        value={field.state.value}
                        onChange={(e) => field.handleChange(e.target.value.toUpperCase())}
                        onBlur={field.handleBlur}
                        autoComplete="off"
                        spellCheck={false}
                        className="font-mono tracking-widest"
                      />
                      <p className="text-[11px] leading-snug text-muted-foreground">
                        Run <span className="font-mono">zem pair</span> on the server, or{' '}
                        <span className="font-mono">zem remote enable</span> to publish it on
                        your Tailscale network first.
                      </p>
                      {isHostOwned() && (
                        <p className="text-[11px] leading-snug text-muted-foreground">
                          This machine&apos;s host redeems the code and keeps the token — this
                          browser never holds one.
                        </p>
                      )}
                    </>
                  )}
                />
              </Field>

              {isEdit && !isHostOwned() && (
                <Field orientation="vertical">
                  <FieldLabel>Token</FieldLabel>
                  <form.Field
                    name="token"
                    children={(field) => (
                      <Input
                        placeholder={server?.token ? 'paired — leave blank to keep' : 'zem_…'}
                        value={field.state.value}
                        onChange={(e) => field.handleChange(e.target.value)}
                        onBlur={field.handleBlur}
                        autoComplete="off"
                        spellCheck={false}
                        className="font-mono"
                      />
                    )}
                  />
                </Field>
              )}
            </>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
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
                  className="w-32"
                  disabled={isConnecting || !serverSchema.safeParse(values).success}
                  onClick={() => handleSubmit(values)}
                >
                  {isConnecting ? 'Connecting...' : isEdit ? 'Save' : 'Connect'}
                </Button>
              )}
            />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
