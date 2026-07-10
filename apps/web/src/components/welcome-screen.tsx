import { useState, useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Settings, Plus, Trash2, ChevronRight, Users, UserPlus, Pencil } from 'lucide-react'
import { useSettingsStore } from '@/store/settings-store'
import { useConnectionStore, type ServerConfig } from '@/store/connection-store'
import { createClient, getClient, hasClient, getCurrentAddress } from '@/lib/connect-client'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'
import { TrafficLights } from './traffic-lights'
import { Accordion } from './accordion'
import { AddServerDialog } from './dialog/add-server-dialog'
import { EditServerDialog } from './dialog/edit-server-dialog'
import { useSessions, useCreateSession, useDeleteSession } from '@/lib/queries'
import { useDialogStore } from '@/store/dialog-store'

interface Session {
  id: number
  name: string
  lastActiveAt: string
}

export function WelcomeScreen() {
  const setSettingsOpen = useSettingsStore(s => s.setSettingsOpen)
  const setSettingsTab = useSettingsStore(s => s.setSettingsTab)
  const [addServerOpen, setAddServerOpen] = useState(false)
  const [editServerOpen, setEditServerOpen] = useState(false)
  const [editServer, setEditServer] = useState<ServerConfig | null>(null)
  const [expandedServers, setExpandedServers] = useState<Set<string>>(new Set())
  const [userNames, setUserNames] = useState<Record<string, string>>({})
  const [serverHealth, setServerHealth] = useState<Record<string, 'connected' | 'connecting' | 'error'>>({})
  const qc = useQueryClient()

  const { servers, activeServerId, removeServer } = useConnectionStore()
  const { data: sessions } = useSessions()
  const createSession = useCreateSession()
  const deleteSession = useDeleteSession()
  const showTextEdit = useDialogStore(s => s.showTextEdit)
  const setActiveSession = useConnectionStore(s => s.setActiveSession)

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

  const checkServerHealth = async (server: ServerConfig) => {
    setServerHealth(prev => ({ ...prev, [server.id]: 'connecting' }))
    try {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 3000)
      const isDev = import.meta.env.DEV
      const url = isDev ? '/' : server.address
      await fetch(url, { method: 'HEAD', signal: controller.signal })
      clearTimeout(timeout)
      setServerHealth(prev => ({ ...prev, [server.id]: 'connected' }))
    } catch {
      setServerHealth(prev => ({ ...prev, [server.id]: 'error' }))
    }
  }

  useEffect(() => {
    // Initialize client from active server first, or first available server
    if (!hasClient()) {
      const serverToConnect = activeServerId
        ? servers.find(s => s.id === activeServerId)
        : servers[0]

      if (serverToConnect) {
        try {
          createClient(serverToConnect.address)
        } catch (e) {
          console.error('Failed to connect to server:', e)
        }
      }
    }

    // Fetch usernames and check health for all servers
    servers.forEach(server => {
      fetchUserName(server)
      checkServerHealth(server)
    })
  }, [servers, activeServerId])

  const handleSessionClick = async (session: Session) => {
    try {
      // Ensure client is connected
      const activeServer = servers.find(s => s.id === activeServerId)
      if (activeServer && !hasClient()) {
        createClient(activeServer.address)
      }

      if (!hasClient()) return

      // Set active session in store
      setActiveSession({
        sessionId: session.id,
        sessionName: session.name,
        focusedWorkspaceId: null,
        focusedTabId: null,
        focusedPaneId: null,
      })

      // Invalidate all queries to force refetch with the connected client
      // This will trigger WorkspacesProvider to update the tiling store
      await qc.invalidateQueries()
    } catch (e) {
      console.error('Failed to open session:', e)
    }
  }

  const handleDeleteServer = (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    removeServer(id)
  }

  const handleEditServer = (server: ServerConfig, e: React.MouseEvent) => {
    e.stopPropagation()
    setEditServer(server)
    setEditServerOpen(true)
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
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs px-2 font-medium text-muted-foreground uppercase tracking-wider">Servers</span>
              <Button
                variant="outline"
                onClick={() => setAddServerOpen(true)}
              >
                <Plus className="size-3" />
                Add Server
              </Button>
            </div>

            {servers.length > 0 ? (
              <div className="space-y-2">
                {servers.map((server) => (
                  <Accordion
                    key={server.id}
                    open={expandedServers.has(server.id)}
                    className='bg-card rounded-2xl border border-border '
                    onOpenChange={(open) => {
                      if (open) {
                        setExpandedServers(prev => new Set(prev).add(server.id))
                      } else {
                        setExpandedServers(prev => {
                          const next = new Set(prev)
                          next.delete(server.id)
                          return next
                        })
                      }
                    }}
                    title={
                      <div className="flex items-center gap-3 w-full p-3 m-1 text-left hover:bg-accent/50 transition-colors rounded-xl">
                        <ChevronRight
                          className={cn(
                            "size-4 text-muted-foreground transition-transform duration-200 shrink-0",
                            expandedServers.has(server.id) && "rotate-90"
                          )}
                        />
                        <div className={cn("size-2 rounded-full shrink-0 transition-colors",
                          serverHealth[server.id] === 'connected' ? "bg-green-400" :
                          serverHealth[server.id] === 'connecting' ? "bg-yellow-400 animate-pulse" :
                          "bg-red-500"
                        )} />
                        <div className="flex-1 flex flex-col items-start min-w-0">
                          <div className="text-sm font-medium truncate">{server.name}</div>
                          <div className="text-xs text-muted-foreground truncate">{getServerSubtext(server)}</div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(e) => handleEditServer(server, e)}
                          className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground shrink-0"
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(e) => handleDeleteServer(server.id, e)}
                          className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive shrink-0"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    }
                  >
                    <div className="border-t border-border/40 bg-playground rounded-2xl m-1 p-2">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="text-xs font-medium px-2 text-muted-foreground uppercase tracking-wider">
                            Sessions
                          </div>
                          <Button
                            variant="ghost"
                            size={"sm"}
                            onClick={async () => {
                              const name = await showTextEdit({
                                title: 'New Session',
                                defaultValue: `Session ${Date.now()}`,
                                confirmLabel: 'Create',
                              })
                              if (name) {
                                createSession.mutate({ name })
                              }
                            }}
                          >
                            <UserPlus className="size-3" />
                            New Session
                          </Button>
                        </div>

                        {sessions && sessions.length > 0 ? (
                          <div className="space-y-2">
                            {sessions.map((session: Session) => (
                              <div
                                key={session.id}
                                className="flex items-center gap-2 p-2 rounded-lg bg-accent/30 hover:bg-accent/50"
                              >
                                <button
                                  onClick={() => handleSessionClick(session)}
                                  className="flex-1 flex items-center gap-2 text-left transition-colors rounded p-1 -m-1"
                                >
                                  <Users className="size-3.5 text-green-400" />
                                  <div className="flex-1 min-w-0">
                                    <div className="text-xs font-medium truncate">{session.name}</div>
                                    <div className="text-[10px] text-muted-foreground">
                                      Last active: {session.lastActiveAt ? new Date(session.lastActiveAt).toLocaleDateString() : 'Never'}
                                    </div>
                                  </div>
                                </button>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    deleteSession.mutate(session.id)
                                  }}
                                  className="p-1 rounded hover:bg-destructive/20 text-muted-foreground hover:text-destructive transition-colors"
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-xs text-muted-foreground py-2 px-1">
                            No sessions yet
                          </div>
                        )}
                      </div>
                    </div>
                  </Accordion>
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

      <EditServerDialog
        open={editServerOpen}
        onOpenChange={setEditServerOpen}
        server={editServer}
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
