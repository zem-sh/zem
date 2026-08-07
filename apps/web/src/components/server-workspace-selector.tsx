import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useConnectionStore, type ServerConfig } from '@/store/connection-store'
import { useWorkspaces, useCreateWorkspace, useDeleteWorkspace, cloneWorkspace, savePreset } from '@/lib/queries'
import { setBaseUrl, getBaseUrl, setCurrentUserUuid } from '@/lib/api-client'
import { useDialogStore } from '@/store/dialog-store'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Accordion } from '@/components/accordion'
import { ChevronRight, ChevronsUpDown, User, CheckCircleOne, Plus, X } from '@mynaui/icons-react'
import { Settings } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ServerDialog } from './dialog/server-dialog'
import { NewWorkspaceDialog } from './dialog/new-workspace-dialog'
import { AdminDialog } from './dialog/admin-dialog'
import { Button } from './ui/button'
import { useContextMenuStore, type ContextMenuEntry } from '@/store/context-menu-store'

export function ServerWorkspaceSelector() {
  const servers = useConnectionStore(s => s.servers)
  const activeServerId = useConnectionStore(s => s.activeServerId)
  const setActiveServer = useConnectionStore(s => s.setActiveServer)
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const setActiveWorkspace = useConnectionStore(s => s.setActiveWorkspace)
  const clearActiveWorkspace = useConnectionStore(s => s.clearActiveWorkspace)
  const qc = useQueryClient()

  const [popoverOpen, setPopoverOpen] = useState(false)
  const { data: workspaces = [] } = useWorkspaces(popoverOpen)
  const createWorkspace = useCreateWorkspace()
  const deleteWorkspace = useDeleteWorkspace()
  const [expandedServers, setExpandedServers] = useState<Set<string>>(new Set())
  const [addServerOpen, setAddServerOpen] = useState(false)
  const [editServer, setEditServer] = useState<ServerConfig | null>(null)
  const [newWorkspaceOpen, setNewWorkspaceOpen] = useState(false)
  const [adminDialogServer, setAdminDialogServer] = useState<{ address: string; uuid: string } | null>(null)
  const [initialAdminTab, setInitialAdminTab] = useState('info')
  const [initialAdminWorkspaceId, setInitialAdminWorkspaceId] = useState<number | undefined>()

  const activeServer = servers.find(s => s.id === activeServerId)

  const ensureClientConnected = async (serverId: string) => {
    const server = servers.find(s => s.id === serverId)
    if (server && getBaseUrl() !== server.address) {
      setBaseUrl(server.address)
      setCurrentUserUuid(server.uuid)
    }
  }

  const handleWorkspaceClick = async (workspaceId: number, workspaceName: string) => {
    if (activeServerId) {
      await ensureClientConnected(activeServerId)
    }
    setActiveWorkspace({
      workspaceId,
      workspaceName,
      focusedProjectId: null,
      focusedTabId: null,
      focusedPaneId: null,
    })
    await qc.invalidateQueries()
  }

  const handleNewWorkspace = () => {
    setNewWorkspaceOpen(true)
  }

  const handleCreateWorkspace = (name: string, baseDirectory: string | null) => {
    createWorkspace.mutate({ name, baseDirectory }, {
      onSuccess: async (newWorkspace) => {
        setNewWorkspaceOpen(false)
        if (activeServerId) {
          await ensureClientConnected(activeServerId)
        }
        setActiveWorkspace({
          workspaceId: newWorkspace.id,
          workspaceName: newWorkspace.name,
          focusedProjectId: null,
          focusedTabId: null,
          focusedPaneId: null,
        })
        await qc.invalidateQueries()
      }
    })
  }

  if (servers.length === 0) {
    return (
      <>
        <button
          onClick={() => setAddServerOpen(true)}
          data-flash
          data-flash-action="click"
          data-flash-label="Add Server"
          className="mx-2 flex items-center justify-center gap-2 rounded-lg bg-foreground/5 px-2 py-1.5 text-xs text-muted-foreground hover:bg-foreground/10 transition-colors cursor-pointer"
        >
          <Plus className="size-3.5" />
          <span>Add Server</span>
        </button>
      <ServerDialog open={addServerOpen} onOpenChange={setAddServerOpen} />
      <ServerDialog
        open={!!editServer}
        onOpenChange={(open) => { if (!open) setEditServer(null) }}
        server={editServer}
      />
      </>
    )
  }

  return (
    <>
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        <PopoverTrigger
          render={
            <button
              data-flash
              data-flash-action="click"
              data-flash-label={`${activeServer?.name ?? 'No server'} · ${activeWorkspace?.workspaceName ?? 'No workspace'}`}
              className="mx-2 flex items-center gap-2 rounded-lg bg-foreground/5 p-2.5 text-xs text-muted-foreground hover:bg-foreground/10 transition-colors cursor-pointer"
            />
          }
        >
          <div className="flex flex-col items-start min-w-0">
            <span className="truncate font-medium text-foreground">{activeServer?.name ?? 'No server'}</span>
            <span className="truncate text-muted-foreground/70">{activeWorkspace?.workspaceName ?? 'No workspace'}</span>
          </div>
          <ChevronsUpDown strokeWidth={2.5} className="size-3.5 shrink-0 ml-auto text-muted-foreground" />
        </PopoverTrigger>
        <PopoverContent side="bottom" sideOffset={4} align="start" className="w-(--anchor-width) bg-pane shadow-md max-h-80 p-0  overflow-y-auto  border border-border">
          <div className="flex flex-col  space-y-1">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-[10px] font-medium  px-2  uppercase tracking-wider">Servers</span>
              <Button
                onClick={() => setAddServerOpen(true)}
                size='icon-sm'
                variant='ghost'
              >
                <Plus className="size-4" />
              </Button>
            </div>

            <div className="flex flex-col gap-0.5">
              {servers.map((server) => (
                <Accordion
                  key={server.id}
                  open={expandedServers.has(server.id)}
                  className={cn(
                    'rounded-md transition-colors mx-1 mb-1 bg-card',
                    server.id === activeServerId
                      ? ''
                      : ''
                  )}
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
                      className="group flex text-muted-foreground items-center gap-2.5 w-full py-2 px-2.5 text-left"
                      onContextMenu={(e) => {
                        e.preventDefault()
                        const items: ContextMenuEntry[] = [
                          {
                            type: 'item',
                            label: 'Edit',
                            onClick: () => {
                              setEditServer(server)
                            }
                          },
                          {
                            type: 'item',
                            label: 'Settings',
                            onClick: () => {
                              setAdminDialogServer({ address: server.address, uuid: server.uuid })
                              setInitialAdminTab('info')
                              setInitialAdminWorkspaceId(undefined)
                            }
                          },
                          { type: 'separator' },
                          {
                            type: 'item',
                            label: 'New Workspace',
                            onClick: () => setNewWorkspaceOpen(true)
                          },
                          { type: 'separator' },
                          {
                            type: 'item',
                            label: 'Delete',
                            danger: true,
                            onClick: () => useConnectionStore.getState().removeServer(server.id)
                          },
                        ]
                        useContextMenuStore.getState().show(e.clientX, e.clientY, items)
                      }}
                    >
                      <ChevronRight
                        className={cn(
                          "size-3.5  transition-transform duration-200 shrink-0",
                          expandedServers.has(server.id) && "rotate-90"
                        )}
                      />
                      <div className="flex-1 flex flex-col items-start min-w-0">
                        <span className="text-xs font-medium text-foreground truncate">{server.name}</span>
                        <span className="text-[10px] text-muted-foreground/60 truncate">{server.address}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAdminDialogServer({ address: server.address, uuid: server.uuid })
                          setInitialAdminTab('info')
                          setInitialAdminWorkspaceId(undefined)
                        }}
                        className="p-1 rounded opacity-0 group-hover:opacity-100 hover:bg-foreground/10 text-muted-foreground hover:text-foreground transition-all shrink-0 cursor-pointer"
                        title="Server settings"
                      >
                        <Settings className="size-3.5" />
                      </button>
                    </div>
                  }
                >
                  <div className="pb-1.5 text-muted-foreground ">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px]  px-2 font-medium uppercase tracking-wider">Workspaces</span>
                      <Button
                        onClick={handleNewWorkspace}
                        size='icon-sm'
                        variant='ghost'
                      >
                        <Plus className="size-4" />
                      </Button>
                    </div>

                    {workspaces.length > 0 ? (
                      <div className="flex flex-col px-1 gap-0.5">
                        {workspaces.map((workspace: any) => (
                          <div
                            key={workspace.id}
                            className="group"
                            onContextMenu={(e) => {
                              e.preventDefault()
                              useContextMenuStore.getState().show(e.clientX, e.clientY, [
                                {
                                  type: 'item',
                                  label: 'Edit',
                                  onClick: () => {
                                    setAdminDialogServer({ address: server.address, uuid: server.uuid })
                                    setInitialAdminTab('workspaces')
                                    setInitialAdminWorkspaceId(workspace.id)
                                  }
                                },
                                {
                                  type: 'item',
                                  label: 'Duplicate Workspace',
                                  onClick: () => cloneWorkspace(workspace.id).catch(() => { })
                                },
                                {
                                  type: 'item',
                                  label: 'Save Workspace as Preset…',
                                  onClick: async () => {
                                    const name = await useDialogStore.getState().showTextEdit({ title: 'Save workspace as preset', defaultValue: workspace.name })
                                    if (name) savePreset('workspace', workspace.id, name).catch(() => { })
                                  }
                                },
                                {
                                  type: 'item',
                                  label: 'Delete',
                                  danger: true,
                                  onClick: () => deleteWorkspace.mutate(workspace.id)
                                },
                              ])
                            }}
                          >
                            <button
                              onClick={() => handleWorkspaceClick(workspace.id, workspace.name)}
                              className={cn(
                                "flex items-center gap-2 p-2.5 rounded-lg text-left transition-all w-full",
                                activeWorkspace?.workspaceId === workspace.id
                                  ? "bg-foreground/5 text-foreground shadow-sm"
                                  : "text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                              )}
                            >
                              <div className={cn('size-2 rounded-full shrink-0', activeWorkspace?.workspaceId === workspace.id ? 'bg-green-500' : 'bg-muted-foreground/20')}></div>
                              <span className="text-xs flex-1 truncate">{workspace.name}</span>
                            <div
                              onClick={(e) => {
                                e.stopPropagation()
                                setAdminDialogServer({ address: server.address, uuid: server.uuid })
                                setInitialAdminTab('workspaces')
                                setInitialAdminWorkspaceId(workspace.id)
                              }}
                              className="p-1 rounded opacity-0 group-hover:opacity-100 hover:bg-foreground/10 text-muted-foreground hover:text-foreground transition-all ml-auto cursor-pointer"
                              title="Workspace settings"
                            >
                              <Settings className="size-3" />
                            </div>
                          </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[10px] text-muted-foreground/50 py-2 px-2.5 italic">
                        No workspaces
                      </div>
                    )}
                  </div>
                </Accordion>
              ))}
            </div>

            {activeWorkspace && (
              <Button
                onClick={clearActiveWorkspace}
                size='lg'
                variant='ghost'
              >
                <X className="size-3.5" />
                <span>Close workspace</span>
              </Button>
            )}
          </div>
        </PopoverContent>
      </Popover>
      <ServerDialog open={addServerOpen} onOpenChange={setAddServerOpen} />
      <NewWorkspaceDialog
        open={newWorkspaceOpen}
        onOpenChange={setNewWorkspaceOpen}
        onCreate={handleCreateWorkspace}
        loading={createWorkspace.isPending}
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
    </>
  )
}
