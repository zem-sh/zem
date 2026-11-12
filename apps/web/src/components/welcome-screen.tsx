import { useState, useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Settings, Plus, Trash2, ChevronRight, Users, UserPlus, Pencil, RefreshCw } from 'lucide-react'
import { useSettingsStore } from '@/store/settings-store'
import { useConnectionStore, type ServerConfig, resetWorkspaceLoaded, syncConnectionsFromHost } from '@/store/connection-store'
import { setBaseUrl, getBaseUrl, setCurrentUserUuid } from '@/lib/api-client'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'
import { TrafficLights } from './traffic-lights'
import { useDesktopStore } from '@/store/desktop-store'
import { Accordion } from './accordion'
import { ServerDialog } from './dialog/server-dialog'
import { AdminDialog } from './dialog/admin-dialog'
import { NewWorkspaceDialog } from './dialog/new-workspace-dialog'
import { useWorkspaces, useCreateWorkspace, useDeleteWorkspace } from '@/lib/queries'
import { timeAgo } from '@/lib/api'
import { LayersOne, LayersThree } from '@mynaui/icons-react'
import { useContextMenuStore, type ContextMenuEntry } from '@/store/context-menu-store'

interface Workspace {
  id: number
  name: string
  last_active_at: string
}

export function WelcomeScreen() {
  const trafficLightsVisible = useDesktopStore(s => s.state?.traffic_lights_visible ?? true)
  const setSettingsOpen = useSettingsStore(s => s.setSettingsOpen)
  const setSettingsTab = useSettingsStore(s => s.setSettingsTab)
  const { servers, activeServerId, removeServer } = useConnectionStore()
  const [addServerOpen, setAddServerOpen] = useState(false)
  const [editServerOpen, setEditServerOpen] = useState(false)
  const [editServer, setEditServer] = useState<ServerConfig | null>(null)
  const [expandedServers, setExpandedServers] = useState<Set<string>>(new Set())
  const [serverHealth, setServerHealth] = useState<Record<string, 'connected' | 'connecting' | 'error'>>(() =>
    Object.fromEntries(servers.map(s => [s.id, 'connecting']))
  )
  const [retryCount, setRetryCount] = useState<Record<string, number>>({})
  const [retrying, setRetrying] = useState<Record<string, boolean>>({})
  const [serverUsername, setServerUsername] = useState<Record<string, string>>({})
  const [serverRole, setServerRole] = useState<Record<string, string>>({})
  const [adminDialogServer, setAdminDialogServer] = useState<ServerConfig | null>(null)
  const [initialAdminTab, setInitialAdminTab] = useState('info')
  const [initialAdminWorkspaceId, setInitialAdminWorkspaceId] = useState<number | undefined>()
  const [newWorkspaceOpen, setNewWorkspaceOpen] = useState(false)
  const qc = useQueryClient()

  const handleCreateWorkspace = (name: string, baseDirectory: string | null) => {
    createWorkspace.mutate({ name, baseDirectory }, {
      onSuccess: () => {
        setNewWorkspaceOpen(false)
      }
    })
  }

  const { data: workspaces } = useWorkspaces(expandedServers.size > 0)
  const createWorkspace = useCreateWorkspace()
  const deleteWorkspace = useDeleteWorkspace()
  const setActiveWorkspace = useConnectionStore(s => s.setActiveWorkspace)

  const checkServerHealth = async (server: ServerConfig) => {
    try {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 3000)
      const res = await fetch(`${server.address}/api/user/info`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'X-User-UUID': server.uuid,
        },
        signal: controller.signal,
      })
      clearTimeout(timeout)
      if (!res.ok) throw new Error('not ok')
      const data = await res.json()
      const wasConnected = serverHealth[server.id] === 'connected'
      setServerHealth(prev => ({ ...prev, [server.id]: 'connected' }))
      setRetryCount(prev => ((prev[server.id] ?? 0) === 0 ? prev : { ...prev, [server.id]: 0 }))
      if (data?.data?.username) {
        setServerUsername(prev => ({ ...prev, [server.id]: data.data.username }))
      }
      if (data?.data?.role) {
        setServerRole(prev => ({ ...prev, [server.id]: data.data.role }))
      }
      return true
    } catch {
      setRetryCount(prev => ((prev[server.id] ?? 0) >= 1 ? prev : { ...prev, [server.id]: 1 }))
      setServerHealth(prev => ({ ...prev, [server.id]: 'error' }))
      return false
    }
  }

  const checkServerHealthSilent = async (server: ServerConfig) => {
    try {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 3000)
      const res = await fetch(`${server.address}/api/user/info`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'X-User-UUID': server.uuid,
        },
        signal: controller.signal,
      })
      clearTimeout(timeout)
      if (!res.ok) throw new Error('not ok')
      const data = await res.json()
      if (serverHealth[server.id] !== 'connected') {
        setServerHealth(prev => ({ ...prev, [server.id]: 'connected' }))
      }
      setRetryCount(prev => ((prev[server.id] ?? 0) === 0 ? prev : { ...prev, [server.id]: 0 }))
      if (data?.data?.username) {
        setServerUsername(prev => ({ ...prev, [server.id]: data.data.username }))
      }
      if (data?.data?.role) {
        setServerRole(prev => ({ ...prev, [server.id]: data.data.role }))
      }
    } catch {
      setRetryCount(prev => ((prev[server.id] ?? 0) >= 1 ? prev : { ...prev, [server.id]: 1 }))
      if (serverHealth[server.id] !== 'error') {
        setServerHealth(prev => ({ ...prev, [server.id]: 'error' }))
      }
    }
  }

  const handleRetryServer = async (server: ServerConfig, e: React.MouseEvent) => {
    e.stopPropagation()
    setRetryCount(prev => ({ ...prev, [server.id]: 0 }))
    setRetrying(prev => ({ ...prev, [server.id]: true }))
    await checkServerHealth(server)
    setRetrying(prev => ({ ...prev, [server.id]: false }))
  }

  useEffect(() => {
    // Always check health for all servers, set base URL from first healthy one
    const initServer = async () => {
      // Pull fresh connections from the host first so the server list is in
      // sync with connections.json (e.g. when the CLI adds a connection while
      // this client is open).
      await syncConnectionsFromHost()
      const freshServers = useConnectionStore.getState().servers
      for (const server of freshServers) {
        const healthy = await checkServerHealth(server)
        if (healthy && !getBaseUrl()) {
          setBaseUrl(server.address)
          setCurrentUserUuid(server.uuid)
          break
        }
      }
    }
    initServer()
  }, [servers, activeServerId])

  // Poll server health every 5s, stop after 1 failure per server. Re-syncs
  // connections from the host on every tick so connections added/removed in
  // connections.json (e.g. via the CLI) appear without a reload.
  useEffect(() => {
    let cancelled = false
    const poll = async () => {
      await syncConnectionsFromHost()
      if (cancelled) return
      const freshServers = useConnectionStore.getState().servers
      if (freshServers.length === 0) return
      freshServers.forEach(server => {
        if ((retryCount[server.id] ?? 0) < 1) {
          checkServerHealthSilent(server)
        }
      })
    }
    poll()
    const interval = setInterval(poll, 5000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [servers, retryCount])

  const handleWorkspaceClick = async (workspace: Workspace) => {
    try {
      const activeServer = servers.find(s => s.id === activeServerId)
      if (!activeServer) return

      const isHealthy = await checkServerHealth(activeServer)
      if (!isHealthy) return

      if (!getBaseUrl()) {
        setBaseUrl(activeServer.address)
        setCurrentUserUuid(activeServer.uuid)
      }

      if (!getBaseUrl()) return

      useSettingsStore.getState().showLoader()
      resetWorkspaceLoaded()

      setActiveWorkspace({
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        focusedProjectId: null,
        focusedTabId: null,
        focusedPaneId: null,
      })

      await qc.invalidateQueries()
    } catch (e) {
      console.error('Failed to open workspace:', e)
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
    if (serverHealth[server.id] !== 'connected') return server.address
    const name = serverUsername[server.id]
    if (!name) return server.address
    return `${server.address} (${name})`
  }

  return (
    <div className='w-full h-full overflow-y-auto'>
      {trafficLightsVisible && <div data-tauri-drag-region className='flex px-3 py-3 justify-between'>
        <TrafficLights />
      </div>}
      <div className="relative flex min-h-full w-full items-center justify-center px-4 py-6 sm:px-6">
        <div className="relative z-10 max-w-xl w-full mx-auto py-6 text-center">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs px-2 font-medium text-muted-foreground uppercase tracking-wider">Servers</span>
              <Button
                variant="secondary"
                onClick={() => setAddServerOpen(true)}
              >
                <Plus className="size-3" />
                Add Server
              </Button>
            </div>

            {servers && servers.length > 0 ? (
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
                      <div
                        className="flex items-center gap-3 w-full p-3 m-1 text-left hover:bg-accent/50 transition-colors rounded-xl"
                        onContextMenu={(e) => {
                          e.preventDefault()
                          const items: ContextMenuEntry[] = [
                            {
                              type: 'item',
                              label: 'Edit',
                              onClick: () => handleEditServer(server, e)
                            },
                            ...(serverRole[server.id] === 'admin' ? [{
                              type: 'item' as const,
                              label: 'Settings',
                              onClick: () => {
                                setAdminDialogServer(server)
                                setInitialAdminTab('info')
                                setInitialAdminWorkspaceId(undefined)
                              }
                            }] : []),
                            { type: 'separator' as const },
                            {
                              type: 'item',
                              label: 'New Workspace',
                              onClick: () => setNewWorkspaceOpen(true)
                            },
                            { type: 'separator' as const },
                            {
                              type: 'item',
                              label: 'Delete',
                              danger: true,
                              onClick: () => handleDeleteServer(server.id, e)
                            },
                          ]
                          useContextMenuStore.getState().show(e.clientX, e.clientY, items)
                        }}
                      >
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
                        {serverHealth[server.id] === 'error' && (retryCount[server.id] ?? 0) >= 1 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e) => handleRetryServer(server, e)}
                            className="h-7 w-7 p-0 text-destructive hover:text-destructive shrink-0"
                          >
                            <RefreshCw className={cn("size-3.5", retrying[server.id] && "animate-spin")} />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(e) => handleEditServer(server, e)}
                          className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground shrink-0"
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        {serverRole[server.id] === 'admin' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation()
                              setAdminDialogServer(server)
                              setInitialAdminTab('info')
                              setInitialAdminWorkspaceId(undefined)
                            }}
                            className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground shrink-0"
                            title="Server settings"
                          >
                            <Settings className="size-3.5" />
                          </Button>
                        )}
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
                    {serverHealth[server.id] === 'error' ? (
                      <div className="border-t border-border/40 bg-secondary rounded-2xl m-1 p-4">
                        <div className="flex flex-col items-center gap-2 text-center">
                          <div className="text-xs text-destructive font-medium">Server unavailable</div>
                          <div className="text-[10px] text-muted-foreground">Unable to connect to {server.address}</div>
                        </div>
                      </div>
                    ) : (
                      <div className="border-t border-border/40 bg-secondary rounded-2xl m-1 p-2">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <div className="text-xs  px-2 text-muted-foreground uppercase tracking-wider">
                              Workspaces
                            </div>
                            <Button
                              variant="ghost"
                              onClick={() => setNewWorkspaceOpen(true)}
                            >
                              <Plus className="size-3.5" />
                              New Workspace
                            </Button>
                          </div>

                          {workspaces && workspaces.length > 0 ? (
                            <div className="space-y-2">
                              {workspaces.map((workspace: Workspace) => (
                                <div
                                  key={workspace.id}
                                  className="flex items-center gap-2 p-2 rounded-lg bg-accent/30 hover:bg-accent/50"
                                  onContextMenu={(e) => {
                                    e.preventDefault()
                                    useContextMenuStore.getState().show(e.clientX, e.clientY, [
                                      {
                                        type: 'item',
                                        label: 'Edit',
                                        onClick: () => {
                                          setAdminDialogServer(server)
                                          setInitialAdminTab('workspaces')
                                          setInitialAdminWorkspaceId(workspace.id)
                                        }
                                      },
                                      {
                                        type: 'item',
                                        label: 'Delete',
                                        danger: true,
                                        onClick: () => deleteWorkspace.mutate(workspace.id)
                                      }
                                    ])
                                  }}
                                >
                                  <button
                                    onClick={() => handleWorkspaceClick(workspace)}
                                    className="flex-1 flex items-center gap-2 text-left transition-colors rounded px-1"
                                  >
                                    <LayersThree className="size-5 stroke-2" />
                                    <div className="flex-1 min-w-0">
                                      <div className="text-xs font-medium truncate">{workspace.name}</div>
                                      <div className="text-[10px] text-muted-foreground">
                                        Last active: {workspace.last_active_at ? timeAgo(workspace.last_active_at) : 'Never'}
                                      </div>
                                    </div>
                                  </button>
                                  {serverRole[server.id] === 'admin' && (
                                    <div
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        setAdminDialogServer(server)
                                        setInitialAdminTab('workspaces')
                                        setInitialAdminWorkspaceId(workspace.id)
                                      }}
                                      className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                                      title="Workspace settings"
                                    >
                                      <Settings className="size-3.5" />
                                    </div>
                                  )}
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      deleteWorkspace.mutate(workspace.id)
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
                              No workspaces yet
                            </div>
                          )}
                        </div>
                      </div>
                    )}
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

      <NewWorkspaceDialog
        open={newWorkspaceOpen}
        onOpenChange={setNewWorkspaceOpen}
        onCreate={handleCreateWorkspace}
        loading={createWorkspace.isPending}
      />

      <ServerDialog
        open={addServerOpen}
        onOpenChange={setAddServerOpen}
      />

      <ServerDialog
        open={editServerOpen}
        onOpenChange={setEditServerOpen}
        server={editServer}
      />

      {adminDialogServer && (
        <AdminDialog
          open={!!adminDialogServer}
          onOpenChange={(open) => { if (!open) { setAdminDialogServer(null); setInitialAdminTab('info'); setInitialAdminWorkspaceId(undefined) } }}
          serverAddress={adminDialogServer.address}
          serverUuid={adminDialogServer.uuid}
          initialTab={initialAdminTab}
          initialWorkspaceId={initialAdminWorkspaceId}
        />
      )}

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
