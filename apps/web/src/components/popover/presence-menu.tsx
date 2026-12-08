import { useState } from 'react'
import { CloudServerIcon, ConnectIcon, Edit03Icon, PlusIcon, PowerIcon, ServerIcon, Settings01Icon, TrashIcon } from '@hugeicons/core-free-icons'
import { ScrollFade } from '../scroll-fade'
import {
  useConnectionStore,
  useServersMenuStore,
  type ServerConfig,
  activateServerConnection,
  removeServerConnection,
} from '@/store/connection-store'
import { setBaseUrl, setCurrentUserUuid } from '@/lib/api-client'
import { isHostOwned } from '@/lib/connections-bridge'
import { ServerDialog } from '../dialog/server-dialog'
import { AdminDialog } from '../dialog/admin-dialog'
import { cn } from '@/lib/utils'
import {
  Icon,
  Popover,
  PopoverArrow,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  Button,
} from '@zem-sh/ui'

interface ServersMenuProps {
  /** Controlled open state. When omitted, the menu owns its state via the shared footer-menu store. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Custom trigger element (rendered as the popover trigger). Defaults to the footer icon. */
  trigger?: React.ReactElement
  /** Side the popover opens on. Defaults to 'top' (footer trigger). */
  side?: 'top' | 'right' | 'bottom' | 'left'
  align?: 'start' | 'center' | 'end'
}

/**
 * Sidebar-footer popup for managing servers: connect and disconnect,
 * add/edit/delete, per-server admin settings.
 */
export function ServersMenu({ open, onOpenChange, trigger, side = 'top', align = 'center' }: ServersMenuProps) {
  const { servers, activeServerId, connectedServerIds, setActiveServer, disconnect } = useConnectionStore()
  const storeMenu = useServersMenuStore()
  const menuOpen = open ?? storeMenu.open
  const setMenuOpen = onOpenChange ?? storeMenu.setOpen
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ServerConfig | null>(null)
  const [adminServer, setAdminServer] = useState<ServerConfig | null>(null)
  // The host always forwards to one server, so there is nothing to disconnect
  // where it owns the list — only which one, and whether to forget it.
  const hostOwned = isHostOwned()

  const handleConnect = (server: ServerConfig) => {
    // Locally that registers the address and token and relays the URL to the
    // pane runtime; where the host owns the list, it asks the host to connect
    // and mirrors the answer. There is no identity to set by hand either way.
    void activateServerConnection(server.id)
  }

  const handleDisconnect = (server: ServerConfig) => {
    disconnect(server.id)
    if (server.id === activeServerId) {
      setActiveServer(null)
      setMenuOpen(false)
    }
  }

  const activeServer = servers.find(s => s.id === activeServerId) ?? null
  const activeCount = servers.filter(s => s.id === activeServerId).length

  return (
    <>
      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverTrigger
          render={
            trigger ?? (
              <Button
                data-flash
                data-flash-label="Servers"
                aria-label="Servers"
                variant='ghost'
                size='icon-lg'
              >
                <Icon icon={ServerIcon} />
              </Button>
            )
          }
        />
        <PopoverContent side={side} align={align} sideOffset={10} className="flex h-60 w-72 flex-col gap-0 p-0">
          <PopoverArrow
            className={
              side === 'right'
                ? 'top-auto -left-2 border-y-0 border-r border-b'
                : 'top-auto -bottom-2 border-t-0 border-r border-b'
            }
          />
          <PopoverHeader>
            <PopoverTitle>Servers</PopoverTitle>
          </PopoverHeader>

          <div className="relative flex min-h-0 flex-1 flex-col">
            <ScrollFade className="space-y-0.5 px-1.5 pt-2 pb-12">
              {servers.length === 0 ? (
                <div className="flex h-20 items-center justify-center text-sm text-muted-foreground">No servers configured</div>
              ) : servers.map(server => {
                const isActive = server.id === activeServerId
                const isConnected = connectedServerIds.includes(server.id)
                return (
                  <div key={server.id} className={cn('group flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-accent/50', isActive && 'bg-accent/30')}>
                    <button
                      type="button"
                      onClick={() => { isActive && !hostOwned ? handleDisconnect(server) : handleConnect(server) }}
                      className="min-w-0 flex-1 text-left"
                      title={isActive && !hostOwned ? 'Disconnect' : 'Connect'}
                    >
                      <p className={cn('truncate text-sm', isActive ? 'font-medium text-foreground' : 'text-foreground/90')}>
                        {server.name}
                      </p>
                      <p className="truncate font-mono text-[10px] text-muted-foreground">{server.address}</p>
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <button
                        type="button"
                        onClick={() => setAdminServer(server)}
                        className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                        aria-label={`Open ${server.name} settings`}
                        title="Server settings"
                      >
                        <Icon icon={Settings01Icon} size="md" />
                      </button>
                      <button
                        type="button"
                        onClick={() => { setEditing(server); setDialogOpen(true) }}
                        className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                        aria-label={`Edit ${server.name}`}
                        title="Edit server"
                      >
                        <Icon icon={Edit03Icon} size="md" />
                      </button>
                      <button
                        type="button"
                        onClick={() => { void removeServerConnection(server.id) }}
                        className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        aria-label={`Remove ${server.name}`}
                        title="Remove server"
                      >
                        <Icon icon={TrashIcon} size="md" />
                      </button>
                      <button
                        type="button"
                        onClick={() => { isActive && !hostOwned ? handleDisconnect(server) : handleConnect(server) }}
                        className={cn(
                          'flex size-6 items-center justify-center rounded-md',
                          isActive && !hostOwned ? 'text-destructive hover:bg-destructive/10' : 'text-muted-foreground hover:bg-foreground/10 hover:text-foreground',
                        )}
                        aria-label={isActive && !hostOwned ? `Disconnect from ${server.name}` : `Connect to ${server.name}`}
                        title={isActive && !hostOwned ? 'Disconnect' : 'Connect'}
                      >
                        <Icon icon={PowerIcon} size="md" />
                      </button>
                    </div>
                    <span
                      className={cn(
                        'size-2 shrink-0 mx-2 rounded-full transition-colors',
                        isConnected ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-muted-foreground/30',
                      )}
                      role="img"
                      aria-label={isConnected ? 'Connected' : 'Disconnected'}
                      title={isConnected ? 'Connected' : 'Disconnected'}
                    />
                  </div>
                )
              })}
            </ScrollFade>
            <Button
              variant="outline"
              size="icon-lg"
              className="absolute bottom-2 right-2 z-10 size-9 rounded-full shadow-md"
              onClick={() => { setEditing(null); setDialogOpen(true) }}
              aria-label="Add server"
              title="Add server"
            >
              <Icon icon={PlusIcon} size="lg" />
            </Button>
          </div>
        </PopoverContent>
      </Popover>

      <ServerDialog open={dialogOpen} onOpenChange={setDialogOpen} server={editing} />
      {adminServer && (
        <AdminDialog
          open={!!adminServer}
          onOpenChange={(open) => { if (!open) setAdminServer(null) }}
          serverAddress={adminServer.address}
          serverUuid={adminServer.uuid}
          transport={adminServer.transport}
          initialTab="info"
        />
      )}
    </>
  )
}
