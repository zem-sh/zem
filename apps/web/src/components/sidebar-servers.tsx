import { useEffect, useState } from 'react'
import { Icon } from '@zem-sh/pane'
import { HugeiconsIcon } from '@hugeicons/react'
import { PencilIcon, PlusIcon, PowerIcon, ServerIcon, Settings01Icon } from '@hugeicons/core-free-icons'
import { useConnectionStore, type ServerConfig, syncConnectionsFromHost } from '@/store/connection-store'
import { useSessionsForServer } from '@/lib/queries'
import { authHeaders } from '@/lib/api-client'
import { cn } from '@/lib/utils'
import { SidebarGroup, SidebarGroupLabel } from '@/components/ui/sidebar'
import { SessionsBody } from './sidebar-session'
import { ServerDialog } from './dialog/server-dialog'
import { AdminDialog } from './dialog/admin-dialog'
import { ServersMenu } from './popover/presence-menu'
import { useContextMenuStore, type ContextMenuEntry } from '@/store/context-menu-store'

/**
 * Sidebar section for the connected server: its title (with edit/settings/
 * disconnect actions) and its sessions. When no server is connected, shows a
 * placeholder and a button that opens the servers menu.
 */
export function SidebarServers() {
  const { servers, connectedServerIds, activeServerId, removeServer, setActiveServer, connect, disconnect } = useConnectionStore()
  const [editServerOpen, setEditServerOpen] = useState(false)
  const [editServer, setEditServer] = useState<ServerConfig | null>(null)
  const [serverUsername, setServerUsername] = useState<string | null>(null)
  const [serverRole, setServerRole] = useState<string | null>(null)
  const [adminDialogServer, setAdminDialogServer] = useState<ServerConfig | null>(null)
  const [serversMenuOpen, setServersMenuOpen] = useState(false)

  const activeServer = servers.find(s => s.id === activeServerId) ?? null

  // The placeholder's menu unmounts without closing when a server connects
  // (its Popover is removed while open), so reset the flag to avoid the popup
  // remounting open after a disconnect.
  useEffect(() => {
    if (activeServerId) setServersMenuOpen(false)
  }, [activeServerId])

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
        const res = await fetch(`${activeServer.address}/api/auth/whoami`, {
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
            onClick: () => connect(server.id),
          }]),
      { type: 'item', label: 'Delete', danger: true, onClick: () => removeServer(server.id) },
    ]
    useContextMenuStore.getState().show(e.clientX, e.clientY, items)
  }

  if (connectedServerIds.length === 0) {
    return (
      <SidebarGroup className="shrink-0">
        <div className="mx-1 flex flex-col items-center gap-3 rounded-lg border border-dashed border-border/60 px-3 py-5 text-center">
          <span className="flex size-9 items-center justify-center rounded-full bg-muted/60 text-muted-foreground">
            <Icon icon={ServerIcon} />
          </span>
          <div className="space-y-0.5">
            <p className="text-xs font-medium text-foreground">No server connected</p>
            <p className="text-[10px] leading-snug text-muted-foreground">
              Connect to a server to browse its sessions
            </p>
          </div>
          <ServersMenu
            side="right"
            align="start"
            open={serversMenuOpen}
            onOpenChange={setServersMenuOpen}
            trigger={
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-md bg-foreground/5 px-2.5 py-1.5 text-xs font-medium text-foreground outline-none transition-colors hover:bg-foreground/10 focus-visible:ring-1 focus-visible:ring-ring active:bg-foreground/15"
              >
                <HugeiconsIcon icon={PlusIcon} className="size-3" />
                Connect a server
              </button>
            }
          />
        </div>
      </SidebarGroup>
    )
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
                onClick={() => { if (!isActive) setActiveServer(id) }}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate">{server.name}</span>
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
                    <button
                      onClick={(e) => { e.stopPropagation(); setAdminDialogServer(server) }}
                      className="rounded p-1 text-muted-foreground outline-none transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                      title="Server settings"
                      aria-label="Server settings"
                    >
                      <HugeiconsIcon icon={Settings01Icon} className="size-3" />
                    </button>
                  )}
                  <button
                    onClick={(e) => { e.stopPropagation(); setEditServer(server); setEditServerOpen(true) }}
                    className="rounded p-1 text-muted-foreground outline-none transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                    title="Edit connection"
                    aria-label="Edit connection"
                  >
                    <HugeiconsIcon icon={PencilIcon} className="size-3" />
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); disconnect(id) }}
                    className="rounded p-1 text-muted-foreground outline-none transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-1 focus-visible:ring-ring"
                    title="Disconnect"
                    aria-label="Disconnect"
                  >
                    <HugeiconsIcon icon={PowerIcon} className="size-3" />
                  </button>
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
  const setActiveServer = useConnectionStore(s => s.setActiveServer)
  const sessions = data ?? []
  return (
    <div className="flex flex-col text-sm">
      {sessions.length === 0 ? (
        <p className="px-2 py-2 text-center text-xs text-muted-foreground">No sessions</p>
      ) : sessions.map(s => (
        <button
          key={s.id}
          type="button"
          className="mx-1 truncate rounded px-2 py-1 text-left text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
          onClick={() => setActiveServer(serverId)}
        >
          {s.name}
        </button>
      ))}
    </div>
  )
}
