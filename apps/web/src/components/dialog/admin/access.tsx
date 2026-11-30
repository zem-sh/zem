import { useCallback, useEffect, useState } from 'react'
import { Icon } from '@zem-sh/pane'
import { HugeiconsIcon } from '@hugeicons/react'
import { Cancel01Icon, CheckIcon, CopyIcon, GlobeIcon, PlusIcon, TrashIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { adminApi } from '@/lib/api'
import type {
  AccessDevice,
  AccessPairingCode,
  AccessRemoteStatus,
  AccessTailnetIdentity,
} from '@/lib/api'
import { useToast } from '@/components/toast-provider'
import { DialogSection, DialogSeparator } from '../shared'
import { LoadingIndicator } from '@/components/loading-indicator'
import { cn } from '@/lib/utils'

interface AccessPanelProps {
  /** How the server sees this connection: `local`, `tailnet` or `token`. */
  transport?: string
}

/**
 * Everything about who may reach this server, replacing the old flow where an
 * operator copied a user UUID out of the users table and pasted it into each
 * client. A UUID identifies; it does not authenticate, so it could not be
 * revoked and anyone who read one could act as that user.
 *
 * Here: publish on Tailscale, hand out single-use pairing codes, and see which
 * devices and tailnet logins currently hold access.
 */
export function AccessPanel({ transport }: AccessPanelProps) {
  const { showToast } = useToast()
  const [devices, setDevices] = useState<AccessDevice[]>([])
  const [codes, setCodes] = useState<AccessPairingCode[]>([])
  const [identities, setIdentities] = useState<AccessTailnetIdentity[]>([])
  const [remote, setRemote] = useState<AccessRemoteStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [newCode, setNewCode] = useState<{ code: string; expiresAt: string } | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [deviceList, codeList, identityList, remoteStatus] = await Promise.all([
        adminApi.listDevices().catch(() => []),
        adminApi.listPairingCodes().catch(() => []),
        adminApi.listTailnetIdentities().catch(() => []),
        adminApi.remoteStatus().catch(() => null),
      ])
      setDevices(deviceList)
      setCodes(codeList)
      setIdentities(identityList)
      setRemote(remoteStatus)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const copy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(key)
      setTimeout(() => setCopied(null), 1500)
    } catch {
      showToast({ title: 'Copy failed', description: value, status: 'error' })
    }
  }

  const createCode = async () => {
    setBusy(true)
    try {
      const result = await adminApi.createPairingCode()
      setNewCode({ code: result.code, expiresAt: result.expires_at })
      await load()
    } catch (e) {
      showToast({
        title: 'Could not create a code',
        description: (e as Error)?.message ?? 'Unknown error',
        status: 'error',
      })
    } finally {
      setBusy(false)
    }
  }

  const toggleRemote = async () => {
    setBusy(true)
    try {
      if (remote?.serve_url) {
        await adminApi.remoteDisable()
        showToast({ title: 'Removed from the tailnet', status: 'success' })
      } else {
        const result = await adminApi.remoteEnable()
        setNewCode({ code: result.pairing_code, expiresAt: result.code_expires_at })
        showToast({
          title: 'Published on the tailnet',
          description: result.status.serve_url ?? '',
          status: 'success',
        })
      }
      await load()
    } catch (e) {
      showToast({
        title: 'Tailscale',
        description: (e as Error)?.message ?? 'Could not change remote access',
        status: 'error',
      })
    } finally {
      setBusy(false)
    }
  }

  const revokeDevice = async (id: string) => {
    try {
      await adminApi.revokeDevice(id)
      await load()
    } catch (e) {
      showToast({ title: 'Could not revoke', description: (e as Error)?.message, status: 'error' })
    }
  }

  const approve = async (login: string) => {
    setBusy(true)
    try {
      const user = await adminApi.approveTailnetLogin(login)
      showToast({
        title: 'Approved',
        description: `${login} can now reach this server as "${user.username}".`,
        status: 'success',
      })
      await load()
    } catch (e) {
      showToast({ title: 'Could not approve', description: (e as Error)?.message, status: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const deny = async (login: string) => {
    try {
      await adminApi.denyTailnetLogin(login)
      await load()
    } catch (e) {
      showToast({ title: 'Could not remove', description: (e as Error)?.message, status: 'error' })
    }
  }

  const pending = identities.filter((identity) => !identity.allowed)
  const approved = identities.filter((identity) => identity.allowed)
  const activeCodes = codes.filter((code) => code.active && !code.used_at)

  if (loading) {
    return (
      <div className="flex items-center justify-center py-10">
        <LoadingIndicator size="md" />
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {/* ── Remote access ─────────────────────────────────────────────────── */}
      <DialogSection className="mb-2" title="REMOTE ACCESS (TAILSCALE)">
        <div className="flex items-start justify-between gap-4 px-2 py-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Icon icon={GlobeIcon} size="md" className="text-muted-foreground" />
              <span className="text-xs font-medium">
                {!remote?.installed
                  ? 'Tailscale is not installed'
                  : !remote.connected
                    ? 'Tailscale is not connected'
                    : remote.serve_url
                      ? 'Published on your tailnet'
                      : 'Not published'}
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
              {remote?.error ?? (remote?.serve_url
                ? 'Other devices on this tailnet can reach the server. They still need an approved login or a pairing code.'
                : `Publishes the server at https://<device>.<tailnet>.ts.net with a certificate Tailscale renews. The server keeps listening on loopback.`)}
            </p>
            {remote?.serve_url && (
              <button
                type="button"
                onClick={() => copy(remote.serve_url!, 'url')}
                className="mt-1.5 flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 font-mono text-[11px] hover:bg-accent"
              >
                <span className="truncate">{remote.serve_url}</span>
                {copied === 'url' ? (
                  <HugeiconsIcon icon={CheckIcon} className="size-3 shrink-0 text-green-800 dark:text-green-400" />
                ) : (
                  <HugeiconsIcon icon={CopyIcon} className="size-3 shrink-0 text-muted-foreground" />
                )}
              </button>
            )}
          </div>
          <Button
            variant={remote?.serve_url ? 'outline' : 'default'}
            size="sm"
            onClick={() => void toggleRemote()}
            disabled={busy || !remote?.connected}
          >
            {remote?.serve_url ? 'Unpublish' : 'Publish'}
          </Button>
        </div>
      </DialogSection>

      {/* ── A code that was just minted ───────────────────────────────────── */}
      {newCode && (
        <div className="mx-2 mb-2 rounded-lg border border-green-500/30 bg-green-500/10 p-3">
          <div className="text-[11px] font-medium text-green-800 dark:text-green-400">
            Pairing code — shown once
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <code className="flex-1 font-mono text-lg tracking-[0.2em] text-foreground">
              {newCode.code}
            </code>
            <Button variant="ghost" size="icon-sm" onClick={() => copy(newCode.code, 'code')}>
              {copied === 'code' ? (
                <HugeiconsIcon icon={CheckIcon} className="size-3.5 text-green-800 dark:text-green-400" />
              ) : (
                <HugeiconsIcon icon={CopyIcon} className="size-3.5" />
              )}
            </Button>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Single use, valid until {newCode.expiresAt}. Enter it in the app on the other
            device, or run{' '}
            <code className="font-mono">zem connect {remote?.serve_url ?? '<address>'} --code {newCode.code}</code>
          </p>
          <Button variant="ghost" size="sm" className="mt-2" onClick={() => setNewCode(null)}>
            Done
          </Button>
        </div>
      )}

      {/* ── Pairing codes ─────────────────────────────────────────────────── */}
      <DialogSection
        className="mb-2"
        title="PAIRING CODES"
        actions={
          <Button variant="ghost" size="sm" onClick={() => void createCode()} disabled={busy}>
            <HugeiconsIcon icon={PlusIcon} className="size-3.5" /> New code
          </Button>
        }
      >
        {activeCodes.length === 0 ? (
          <p className="px-2 py-2 text-xs text-muted-foreground">
            No codes waiting. Create one to let another device in without sharing a password.
          </p>
        ) : (
          activeCodes.map((code, i) => (
            <div key={code.id}>
              {i > 0 && <DialogSeparator />}
              <div className="flex items-center gap-3 px-2 py-2">
                <code className="w-24 font-mono text-[10px] text-muted-foreground">{code.id}</code>
                <span className="flex-1 truncate text-xs">
                  {code.note || <span className="text-muted-foreground">no note</span>}
                </span>
                <span className="text-[10px] text-muted-foreground">
                  expires {code.expires_at.slice(11, 16)}Z
                </span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => void adminApi.revokePairingCode(code.id).then(load)}
                >
                  <HugeiconsIcon icon={TrashIcon} className="size-3" />
                </Button>
              </div>
            </div>
          ))
        )}
      </DialogSection>

      {/* ── Tailnet logins ────────────────────────────────────────────────── */}
      <DialogSection className="mb-2" title="TAILNET LOGINS">
        {identities.length === 0 && (
          <p className="px-2 py-2 text-xs text-muted-foreground">
            Nobody has tried to reach this server from the tailnet yet.
          </p>
        )}
        {pending.map((identity, i) => (
          <div key={identity.login}>
            {i > 0 && <DialogSeparator />}
            <div className="flex items-center gap-3 px-2 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium">{identity.login}</div>
                <div className="text-[10px] text-amber-800 dark:text-amber-400">
                  Requested access{identity.last_seen_at ? ` · ${identity.last_seen_at.slice(0, 16)}Z` : ''}
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={() => void approve(identity.login)} disabled={busy}>
                <HugeiconsIcon icon={CheckIcon} className="size-3" /> Allow
              </Button>
              <Button size="icon-xs" variant="ghost" onClick={() => void deny(identity.login)}>
                <HugeiconsIcon icon={Cancel01Icon} className="size-3" />
              </Button>
            </div>
          </div>
        ))}
        {approved.map((identity) => (
          <div key={identity.login}>
            <DialogSeparator />
            <div className="flex items-center gap-3 px-2 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium">{identity.login}</div>
                <div className="text-[10px] text-muted-foreground">
                  as {identity.username ?? '—'}
                  {identity.last_seen_at ? ` · last seen ${identity.last_seen_at.slice(0, 16)}Z` : ''}
                </div>
              </div>
              <Button
                size="icon-xs"
                variant="ghost"
                className="text-destructive"
                onClick={() => void deny(identity.login)}
                title="Revoke access"
              >
                <HugeiconsIcon icon={TrashIcon} className="size-3" />
              </Button>
            </div>
          </div>
        ))}
      </DialogSection>

      {/* ── Devices ───────────────────────────────────────────────────────── */}
      <DialogSection title="PAIRED DEVICES">
        {devices.filter((device) => !device.revoked_at).length === 0 && (
          <p className="px-2 py-2 text-xs text-muted-foreground">
            No devices hold a token.
            {transport === 'local' && ' This connection is local, so it does not need one.'}
          </p>
        )}
        {devices.map((device, i) => {
          const revoked = Boolean(device.revoked_at)
          return (
            <div key={device.id}>
              {i > 0 && <DialogSeparator />}
              <div className={cn('flex items-center gap-3 px-2 py-2', revoked && 'opacity-50')}>
                <code className="w-20 font-mono text-[10px] text-muted-foreground">
                  {device.id.slice(0, 8)}
                </code>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium">{device.label || 'unnamed'}</div>
                  <div className="text-[10px] text-muted-foreground">
                    {device.username ?? 'deleted user'} · {device.hint}
                    {device.expires_at ? ` · expires ${device.expires_at.slice(0, 10)}` : ''}
                  </div>
                </div>
                <span className="text-[10px] text-muted-foreground">
                  {revoked
                    ? 'revoked'
                    : device.last_used_at
                      ? device.last_used_at.slice(0, 16) + 'Z'
                      : 'never used'}
                </span>
                {!revoked && (
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    className="text-destructive"
                    onClick={() => void revokeDevice(device.id)}
                    title="Revoke this device"
                  >
                    <HugeiconsIcon icon={TrashIcon} className="size-3" />
                  </Button>
                )}
              </div>
            </div>
          )
        })}
      </DialogSection>
    </div>
  )
}
