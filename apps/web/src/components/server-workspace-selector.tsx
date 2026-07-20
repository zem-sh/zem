import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useConnectionStore } from '@/store/connection-store'
import { useWorkspaces, useCreateWorkspace } from '@/lib/queries'
import { setBaseUrl, getBaseUrl, setCurrentUserUuid } from '@/lib/api-client'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Accordion } from '@/components/accordion'
import { ChevronRight, ChevronsUpDown, User, CheckCircleOne, Plus, X } from '@mynaui/icons-react'
import { cn } from '@/lib/utils'
import { ServerDialog } from './dialog/server-dialog'
import { useDialogStore } from '@/store/dialog-store'
import { Button } from './ui/button'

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
  const showTextEdit = useDialogStore(s => s.showTextEdit)
  const [expandedServers, setExpandedServers] = useState<Set<string>>(new Set())
  const [addServerOpen, setAddServerOpen] = useState(false)

  const activeServer = servers.find(s => s.id === activeServerId)
  const wsConnected = useConnectionStore(s => s.wsConnected)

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

  const handleNewWorkspace = async () => {
    const name = await showTextEdit({
      title: 'New Workspace',
      defaultValue: `Workspace ${Date.now()}`,
      confirmLabel: 'Create',
    })
    if (name) {
      createWorkspace.mutate({ name }, {
        onSuccess: async (newWorkspace) => {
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
  }

  if (servers.length === 0) {
    return (
      <>
        <button
          onClick={() => setAddServerOpen(true)}
          className="mx-2 flex items-center justify-center gap-2 rounded-lg bg-foreground/5 px-2 py-1.5 text-xs text-muted-foreground hover:bg-foreground/10 transition-colors cursor-pointer"
        >
          <Plus className="size-3.5" />
          <span>Add Server</span>
        </button>
        <ServerDialog open={addServerOpen} onOpenChange={setAddServerOpen} />
      </>
    )
  }

  return (
    <>
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        <PopoverTrigger
          render={
            <button
              className="mx-2 flex items-center gap-2 rounded-lg bg-foreground/5 p-2.5 text-xs text-muted-foreground hover:bg-foreground/10 transition-colors cursor-pointer"
            />
          }
        >
          <span className={cn("size-2 shrink-0 rounded-full", wsConnected ? "bg-green-400" : "bg-red-400")} />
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
                    <div className="flex text-muted-foreground items-center gap-2.5 w-full py-2 px-2.5 text-left">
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
                          <button
                            key={workspace.id}
                            onClick={() => handleWorkspaceClick(workspace.id, workspace.name)}
                            className={cn(
                              "flex items-center gap-2 p-2.5 rounded-lg text-left transition-all",
                              activeWorkspace?.workspaceId === workspace.id
                                ? "bg-foreground/5 text-foreground shadow-sm"
                                : "text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                            )}
                          >
                            <div className={cn('size-2 rounded-full', activeWorkspace?.workspaceId === workspace.id ? 'bg-green-500' : 'bg-muted-foreground/20')}></div>
                            <span className="text-xs flex-1 truncate">{workspace.name}</span>
                          </button>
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
    </>
  )
}
