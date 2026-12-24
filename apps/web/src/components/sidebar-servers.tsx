import { useEffect, useState } from 'react'
import { Edit03Icon, MoreHorizontalIcon, PlusIcon, PowerIcon, Settings01Icon } from '@hugeicons/core-free-icons'
import {
  useConnectionStore,
  type ServerConfig,
  syncConnectionsFromHost,
  activateServerConnection,
  removeServerConnection,
} from '@/store/connection-store'
import { useSessionsForServer } from '@/lib/queries'
import { authHeaders, apiBaseUrl } from '@/lib/api-client'
import { SessionsBody } from './sidebar-session'
import { CreateSessionDialog } from '@/components/dialog/create-session-dialog'
import { ServerDialog } from './dialog/server-dialog'
import { AdminDialog } from './dialog/admin-dialog'
import { useContextMenuStore, type ContextMenuEntry } from '@/store/context-menu-store'
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Icon } from '@zem-sh/ui'
import { SidebarGroup, SidebarGroupLabel } from '@/components/sidebar'

let roleInflight: { key: string; promise: Promise<string | null> } | null = null

/** One whoami for the sidebar role, shared across StrictMode remounts. */
function readServerRole(server: ServerConfig): Promise<string | null> {
  const key = `${server.id}\0${server.address}`
  if (roleInflight?.key === key) return roleInflight.promise
  const promise = (async () => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 3000)
    try {
      const res = await fetch(`${apiBaseUrl(server.address)}/api/auth/whoami`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(server.id),
        },
        signal: controller.signal,
      })
      if (!res.ok) return null
      const data = await res.json()
      return (data?.data?.role as string | undefined) ?? null
    } catch {
      return null
    } finally {
      clearTimeout(timeout)
    }
  })().finally(() => {
    if (roleInflight?.promise === promise) roleInflight = null
  })
  roleInflight = { key, promise }
  return promise
}

/**
 * Sidebar section for the connected server: its title (with edit/settings/
 * disconnect actions) and its sessions.
 */
export function SidebarServers() {
  const { servers, connectedServerIds, activeServerId, disconnect } = useConnectionStore()
  const [editServerOpen, setEditServerOpen] = useState(false)
  const [editServer, setEditServer] = useState<ServerConfig | null>(null)
  const [serverRole, setServerRole] = useState<string | null>(null)
  const [adminDialogServer, setAdminDialogServer] = useState<ServerConfig | null>(null)
  const [newSessionServerId, setNewSessionServerId] = useState<string | null>(null)
  // Keep the active server's session list cached so the "new session" dialog
  // already knows the next default name when it opens.
  useSessionsForServer(activeServerId)
  const { data: newSessionServerSessions } = useSessionsForServer(newSessionServerId)

  const openNewSession = async (server: ServerConfig) => {
    if (server.id !== activeServerId) {
      await activateServerConnection(server.id)
      if (useConnectionStore.getState().activeServerId !== server.id) return
    }
    setNewSessionServerId(server.id)
  }

  // Keep the host list in sync while this page is open (the CLI can add or
  // switch a connection). Role is read once per connection and again when the
  // window is focused, which is enough to show or hide admin actions.
  useEffect(() => {
    let cancelled = false

    const syncHost = () => {
      if (document.visibilityState !== 'visible') return
      void syncConnectionsFromHost()
    }

    const refreshRole = async () => {
      const server = useConnectionStore.getState().getActiveServer()
      if (!server) return
      const role = await readServerRole(server)
      if (!cancelled) setServerRole(role)
    }

    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      syncHost()
      void refreshRole()
    }

    void syncConnectionsFromHost()
    void refreshRole()
    const interval = setInterval(syncHost, 30_000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      cancelled = true
      clearInterval(interval)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [activeServerId])

  const serverContextMenu = (server: ServerConfig, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const items: ContextMenuEntry[] = [
      { type: 'item', label: 'Edit', onClick: () => { setEditServer(server); setEditServerOpen(true) } },
      ...(serverRole === 'admin' ? [{
        type: 'item' as const,
        label: 'Server settings',
        onClick: () => setAdminDialogServer(server),
      }] : []),
      { type: 'separator' as const },
      ...(connectedServerIds.includes(server.id)
        ? [{
          type: 'item' as const,
          label: 'Disconnect',
          danger: true,
          onClick: () => disconnect(server.id),
        }]
        : [{
          type: 'item' as const,
          label: 'Connect',
          onClick: () => { void activateServerConnection(server.id) },
        }]),
      { type: 'item', label: 'Delete', danger: true, onClick: () => { void removeServerConnection(server.id) } },
    ]
    useContextMenuStore.getState().show(e.clientX, e.clientY, items)
  }

  return (
    <>
      {connectedServerIds.map((id) => {
        const server = servers.find(s => s.id === id)
        if (!server) return null
        const isActive = id === activeServerId
        return (
          <SidebarGroup key={id} className={isActive ? 'min-h-0 shrink' : 'shrink-0'}>
            <SidebarGroupLabel className="group/label">
              <span
                className="flex w-full cursor-default items-center justify-between gap-1"
                onContextMenu={(e) => serverContextMenu(server, e)}
                onClick={() => { if (!isActive) void activateServerConnection(id) }}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate px-2">{server.name}</span>
                  {connectedServerIds.length > 1 && (
                    <span
                      className={
                        'shrink-0 rounded px-1 text-[9px] uppercase tracking-wide ' +
                        (isActive ? 'bg-foreground/10 text-foreground' : 'bg-muted/60 text-muted-foreground')
                      }
                    >
                      {isActive ? 'active' : connectedServerIds.length > 1 ? 'connected' : ''}
                    </span>
                  )}
                </span>
                <span className="mr-1 flex items-center opacity-0 transition-opacity duration-150 group-hover/label:opacity-100 focus-within:opacity-100">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={(e) => { e.stopPropagation(); void openNewSession(server) }}
                    title="New session"
                    aria-label={`New session on ${server.name}`}
                  >
                    <Icon icon={PlusIcon} size="xl" />
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={(e) => e.stopPropagation()}
                          title="Server actions"
                          aria-label={`Server actions for ${server.name}`}
                        />
                      }
                    >
                      <Icon icon={MoreHorizontalIcon} size="xl" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44" onClick={(e) => e.stopPropagation()}>
                      {serverRole === 'admin' && isActive && (
                        <DropdownMenuItem onClick={() => setAdminDialogServer(server)}>
                          <Icon icon={Settings01Icon} size="md" />
                          Server settings
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onClick={() => { setEditServer(server); setEditServerOpen(true) }}>
                        <Icon icon={Edit03Icon} size="md" />
                        Edit connection
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => disconnect(id)} className="text-destructive">
                        <Icon icon={PowerIcon} size="md" />
                        Disconnect
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </span>
              </span>
            </SidebarGroupLabel>
            {isActive ? (
              <SessionsBody className="flex-1" />
            ) : (
              <ServerSessionList serverId={id} />
            )}
          </SidebarGroup>
        )
      })}

      <CreateSessionDialog
        open={newSessionServerId !== null}
        onOpenChange={(open) => { if (!open) setNewSessionServerId(null) }}
        defaultName={`Untitled ${(newSessionServerSessions?.length ?? 0) + 1}`}
      />
      <ServerDialog open={editServerOpen} onOpenChange={setEditServerOpen} server={editServer} />
      {adminDialogServer && (
        <AdminDialog
          open={!!adminDialogServer}
          onOpenChange={(open) => { if (!open) setAdminDialogServer(null) }}
          serverAddress={adminDialogServer.address}
          serverUuid={adminDialogServer.uuid}
          transport={adminDialogServer.transport}
          initialTab="info"
        />
      )}
    </>
  )
}

/** Sessions of a connected but non-focused server; clicking one focuses it. */
function ServerSessionList({ serverId }: { serverId: string }) {
  const { data } = useSessionsForServer(serverId)
  const sessions = data ?? []
  return (
    <div className="flex flex-col text-sm">
      {sessions.length === 0 ? (
        <p className="px-2 py-2 text-center text-xs text-muted-foreground">No sessions</p>
      ) : sessions.map(s => (
        <button
          key={s.id}
          type="button"
          className="mx-1 truncate rounded py-1 text-left text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
          onClick={() => void activateServerConnection(serverId)}
        >
          {s.name}
        </button>
      ))}
    </div>
  )
}
