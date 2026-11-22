import { useEffect, useState } from 'react'
import { Pencil, Plus, Power, Server, Settings } from 'lucide-react'
import { useConnectionStore, type ServerConfig, syncConnectionsFromHost } from '@/store/connection-store'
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
 * placeholder and a button that opens the servers menu. The local server is
 * labelled "this machine".
 */
export function SidebarServers() {
  const { servers, activeServerId, removeServer, setActiveServer } = useConnectionStore()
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
        const res = await fetch(`${activeServer.address}/api/user/info`, {
          method: 'GET',
          headers: { 'Content-Type': 'application/json', 'X-User-UUID': activeServer.uuid },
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
      { type: 'item', label: 'Delete', danger: true, onClick: () => removeServer(server.id) },
    ]
    useContextMenuStore.getState().show(e.clientX, e.clientY, items)
  }

  if (!activeServer) {
    return (
      <SidebarGroup className="shrink-0">
        <div className="mx-1 flex flex-col items-center gap-3 rounded-lg border border-dashed border-border/60 px-3 py-5 text-center">
          <span className="flex size-9 items-center justify-center rounded-full bg-muted/60 text-muted-foreground">
            <Server className="size-4" />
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
                <Plus className="size-3" />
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
      <SidebarGroup className="min-h-0 shrink">
        <SidebarGroupLabel className="group/label">
          <span
            className="flex w-full cursor-default items-center justify-between gap-1"
            onContextMenu={(e) => serverContextMenu(activeServer, e)}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate">{activeServer.isLocal ? 'this machine' : activeServer.name}</span>
            </span>
            <span className="flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover/label:opacity-100 focus-within:opacity-100">
              {serverRole === 'admin' && (
                <button
                  onClick={(e) => { e.stopPropagation(); setAdminDialogServer(activeServer) }}
                  className="rounded p-1 text-muted-foreground outline-none transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                  title="Server settings"
                  aria-label="Server settings"
                >
                  <Settings className="size-3" />
                </button>
              )}
              <button
                onClick={(e) => { e.stopPropagation(); setEditServer(activeServer); setEditServerOpen(true) }}
                className="rounded p-1 text-muted-foreground outline-none transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                title="Edit connection"
                aria-label="Edit connection"
              >
                <Pencil className="size-3" />
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); setActiveServer(null) }}
                className="rounded p-1 text-muted-foreground outline-none transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-1 focus-visible:ring-ring"
                title="Disconnect"
                aria-label="Disconnect"
              >
                <Power className="size-3" />
              </button>
            </span>
          </span>
        </SidebarGroupLabel>
        <SessionsBody className="flex-1" />
      </SidebarGroup>

      <ServerDialog open={editServerOpen} onOpenChange={setEditServerOpen} server={editServer} />
      {adminDialogServer && (
        <AdminDialog
          open={!!adminDialogServer}
          onOpenChange={(open) => { if (!open) setAdminDialogServer(null) }}
          serverAddress={adminDialogServer.address}
          serverUuid={adminDialogServer.uuid}
          initialTab="info"
        />
      )}
    </>
  )
}
