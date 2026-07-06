import { useState, useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Settings, Plus, Trash2, ChevronRight, Users, UserPlus } from 'lucide-react'
import { useSettingsStore } from '@/store/settings-store'
import { useServerStore, type ServerConfig } from '@/store/server-store'
import { createClient, getClient, hasClient, getCurrentAddress } from '@/lib/connect-client'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'
import { TrafficLights } from './traffic-lights'
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from './ui/collapsible'
import { AddServerDialog } from './dialog/add-server-dialog'
import { useSessions } from '@/lib/queries'

interface Session {
  id: number
  name: string
  lastActiveAt: string
}

export function WelcomeScreen() {
  const setSettingsOpen = useSettingsStore(s => s.setOpen)
  const setSettingsTab = useSettingsStore(s => s.setTab)
  const [addServerOpen, setAddServerOpen] = useState(false)
  const [expandedServers, setExpandedServers] = useState<Set<string>>(new Set())
  const [userNames, setUserNames] = useState<Record<string, string>>({})
  const qc = useQueryClient()

  const { servers, activeServerId, removeServer } = useServerStore()
  const { data: sessions } = useSessions()

  const toggleServer = (serverId: string) => {
    setExpandedServers(prev => {
      const next = new Set(prev)
      if (next.has(serverId)) {
        next.delete(serverId)
      } else {
        next.add(serverId)
      }
      return next
    })
  }

  const fetchUserName = async (server: ServerConfig) => {
    try {
      const currentAddress = getCurrentAddress()
      if (currentAddress !== server.address) return

      const client = getClient()
      const res = await client.getUserInfo({ uuid: server.uuid })
      setUserNames(prev => ({ ...prev, [server.id]: res.username || server.uuid }))
    } catch {
      setUserNames(prev => ({ ...prev, [server.id]: server.uuid }))
    }
  }

  useEffect(() => {
    // Initialize client from active server first
    if (activeServerId) {
      const server = servers.find(s => s.id === activeServerId)
      if (server && !hasClient()) {
        try {
          createClient(server.address)
        } catch (e) {
          console.error('Failed to connect to active server:', e)
        }
      }
    }

    if (hasClient()) {
      qc.invalidateQueries()
    }

    // Fetch usernames for all servers
    servers.forEach(server => {
      if (!userNames[server.id]) {
        fetchUserName(server)
      }
    })
  }, [servers, activeServerId])

  const handleSessionClick = async (_session: Session) => {
    try {
      // Ensure client is connected
      const activeServer = servers.find(s => s.id === activeServerId)
      if (activeServer && !hasClient()) {
        createClient(activeServer.address)
      }

      if (!hasClient()) return

      // Force refetch all queries
      await qc.refetchQueries()
    } catch (e) {
      console.error('Failed to open session:', e)
    }
  }

  const handleDeleteServer = (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    removeServer(id)
  }

  const getServerSubtext = (server: ServerConfig) => {
    const userName = userNames[server.id] || server.uuid
    return `${server.address} (${userName})`
  }

  return (
    <div className='w-full'>
      <div data-tauri-drag-region className='flex px-3 py-3 justify-between'>
        <TrafficLights />
      </div>
      <div className="relative h-full w-full flex items-center justify-center overflow-hidden">
        <div className="relative z-10 max-w-lg w-full mx-auto py-6 text-center">
          <div className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Servers</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setAddServerOpen(true)}
                className="h-7 gap-1 text-xs"
              >
                <Plus className="size-3" />
                Add Server
              </Button>
            </div>

            {servers.length > 0 ? (
              <div className="space-y-2">
                {servers.map((server) => (
                  <Collapsible
                    key={server.id}
                    open={expandedServers.has(server.id)}
                    onOpenChange={() => toggleServer(server.id)}
                  >
                    <div className="rounded-xl border border-border/60 bg-card/40 backdrop-blur overflow-hidden">
                      <div className="flex items-center gap-3 p-3 text-left hover:bg-accent/50 transition-colors">
                        <CollapsibleTrigger className="flex-1 flex items-center gap-3 min-w-0">
                          <ChevronRight
                            className={`size-4 text-muted-foreground transition-transform duration-200 shrink-0 ${expandedServers.has(server.id) ? 'rotate-90' : ''
                              }`}
                          />
                          <div className={cn("size-2 rounded-full  shrink-0",
                            activeServerId === server.id ? "bg-green-400" : "bg-red-500"
                          )} />
                          <div className="flex-1  flex flex-col items-start  min-w-0">
                            <div className="text-sm font-medium truncate">{server.name}</div>
                            <div className="text-xs text-muted-foreground truncate">{getServerSubtext(server)}</div>
                          </div>
                        </CollapsibleTrigger>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(e) => handleDeleteServer(server.id, e)}
                          className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive shrink-0"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                      <CollapsibleContent>
                        <div className="border-t border-border/40 px-3 pb-3">
                          <div className="pt-3 space-y-3">
                            <div className="flex items-center justify-between">
                              <div className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                                Sessions
                              </div>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-6 gap-1 text-xs"
                              >
                                <UserPlus className="size-3" />
                                New Session
                              </Button>
                            </div>

                            {sessions && sessions.length > 0 ? (
                              <div className="space-y-1">
                                {sessions.map((session: Session) => (
                                  <button
                                    key={session.id}
                                    onClick={() => handleSessionClick(session)}
                                    className="w-full flex items-center gap-2 p-2 rounded-lg bg-accent/30 text-left hover:bg-accent/50 transition-colors"
                                  >
                                    <Users className="size-3.5 text-green-400" />
                                    <div className="flex-1 min-w-0">
                                      <div className="text-xs font-medium truncate">{session.name}</div>
                                      <div className="text-[10px] text-muted-foreground">
                                        Last active: {session.lastActiveAt ? new Date(session.lastActiveAt).toLocaleDateString() : 'Never'}
                                      </div>
                                    </div>
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <div className="text-xs text-muted-foreground py-2 px-1">
                                No sessions yet
                              </div>
                            )}
                          </div>
                        </div>
                      </CollapsibleContent>
                    </div>
                  </Collapsible>
                ))}
              </div>
            ) : (
              <div className="flex flex-col items-center gap-4 py-8">
                <div className="text-sm text-muted-foreground">No servers added yet</div>
              </div>
            )}
          </div>
        </div>
      </div>

      <AddServerDialog
        open={addServerOpen}
        onOpenChange={setAddServerOpen}
      />

      <Button
        variant="ghost"
        size="sm"
        onClick={() => { setSettingsOpen(true); setSettingsTab('general') }}
        className="absolute bottom-4 left-2 gap-2 text-muted-foreground"
      >
        <Settings className="size-3.5" />
        Settings
      </Button>
    </div>
  )
}
