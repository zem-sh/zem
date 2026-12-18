import { useEffect, useState } from 'react'
import { Edit03Icon, PowerIcon, Settings01Icon } from '@hugeicons/core-free-icons'
import {
  useConnectionStore,
  type ServerConfig,
  syncConnectionsFromHost,
  activateServerConnection,
  removeServerConnection,
} from '@/store/connection-store'
import { useSessionsForServer } from '@/lib/queries'
import { authHeaders, apiBaseUrl } from '@/lib/api-client'
import { cn } from '@/lib/utils'
import { SessionsBody } from './sidebar-session'
import { ServerDialog } from './dialog/server-dialog'
import { AdminDialog } from './dialog/admin-dialog'
import { useContextMenuStore, type ContextMenuEntry } from '@/store/context-menu-store'
import { Button, Icon } from '@zem-sh/ui'
import { SidebarGroup, SidebarGroupLabel } from '@/components/sidebar'

/**
 * Sidebar section for the connected server: its title (with edit/settings/
 * disconnect actions) and its sessions.
 */
export function SidebarServers() {
  const { servers, connectedServerIds, activeServerId, disconnect } = useConnectionStore()
  const [editServerOpen, setEditServerOpen] = useState(false)
  const [editServer, setEditServer] = useState<ServerConfig | null>(null)
  const [serverUsername, setServerUsername] = useState<string | null>(null)
  const [serverRole, setServerRole] = useState<string | null>(null)
  const [adminDialogServer, setAdminDialogServer] = useState<ServerConfig | null>(null)

  const activeServer = servers.find(s => s.id === activeServerId) ?? null

  // Re-sync connections from the host bridge (connections.json) and refresh
  // the connected user's name and role while a server is connected.
  useEffect(() => {
    let cancelled = false
    const poll = async () => {
      await syncConnectionsFromHost()
      if (cancelled || !activeServer) return
      try {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), 3000)
        const res = await fetch(`${apiBaseUrl(activeServer.address)}/api/auth/whoami`, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders(activeServer.id),
          },
          signal: controller.signal,
        })
        clearTimeout(timeout)
        if (!res.ok) throw new Error('not ok')
        const data = await res.json()
        if (cancelled) return
        setServerUsername(data?.data?.username ?? null)
        setServerRole(data?.data?.role ?? null)
      } catch {
        if (!cancelled) setServerRole(null)
      }
    }
    poll()
    const interval = setInterval(poll, 5000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [activeServer])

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
                <span className="flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover/label:opacity-100 focus-within:opacity-100">
                  {serverRole === 'admin' && isActive && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      onClick={(e) => { e.stopPropagation(); setAdminDialogServer(server) }}
                      title="Server settings"
                      aria-label="Server settings"
                    >
                      <Icon icon={Settings01Icon} size="sm" />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={(e) => { e.stopPropagation(); setEditServer(server); setEditServerOpen(true) }}
                    title="Edit connection"
                    aria-label="Edit connection"
                  >
                    <Icon icon={Edit03Icon} size="sm" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={(e) => {
                      e.stopPropagation()
                      disconnect(id)
                    }}
                    title="Disconnect"
                    aria-label="Disconnect"
                  >
                    <Icon icon={PowerIcon} size="sm" />
                  </Button>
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
