import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useConnectionStore } from '@/store/connection-store'
import { useSessions, useCreateSession } from '@/lib/queries'
import { setBaseUrl, getBaseUrl } from '@/lib/api-client'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Accordion } from '@/components/accordion'
import { ChevronRight, ChevronsUpDown, User, CheckCircleOne, Plus, X } from '@mynaui/icons-react'
import { cn } from '@/lib/utils'
import { AddServerDialog } from './dialog/add-server-dialog'
import { useDialogStore } from '@/store/dialog-store'
import { Button } from './ui/button'

export function ServerSessionSelector() {
  const servers = useConnectionStore(s => s.servers)
  const activeServerId = useConnectionStore(s => s.activeServerId)
  const setActiveServer = useConnectionStore(s => s.setActiveServer)
  const activeSession = useConnectionStore(s => s.activeSession)
  const setActiveSession = useConnectionStore(s => s.setActiveSession)
  const clearActiveSession = useConnectionStore(s => s.clearActiveSession)
  const qc = useQueryClient()

  const { data: sessions = [] } = useSessions()
  const createSession = useCreateSession()
  const showTextEdit = useDialogStore(s => s.showTextEdit)
  const [expandedServers, setExpandedServers] = useState<Set<string>>(new Set())
  const [addServerOpen, setAddServerOpen] = useState(false)

  const activeServer = servers.find(s => s.id === activeServerId)

  const ensureClientConnected = async (serverId: string) => {
    const server = servers.find(s => s.id === serverId)
    if (server && getBaseUrl() !== server.address) {
      setBaseUrl(server.address)
    }
  }

  const handleSessionClick = async (sessionId: number, sessionName: string) => {
    if (activeServerId) {
      await ensureClientConnected(activeServerId)
    }
    setActiveSession({
      sessionId,
      sessionName,
      focusedWorkspaceId: null,
      focusedTabId: null,
      focusedPaneId: null,
    })
    await qc.invalidateQueries()
  }

  const handleNewSession = async () => {
    const name = await showTextEdit({
      title: 'New Session',
      defaultValue: `Session ${Date.now()}`,
      confirmLabel: 'Create',
    })
    if (name) {
      createSession.mutate({ name }, {
        onSuccess: async (newSession) => {
          if (activeServerId) {
            await ensureClientConnected(activeServerId)
          }
          setActiveSession({
            sessionId: newSession.id,
            sessionName: newSession.name,
            focusedWorkspaceId: null,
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
        <AddServerDialog open={addServerOpen} onOpenChange={setAddServerOpen} />
      </>
    )
  }

  return (
    <>
      <Popover>
        <PopoverTrigger
          render={
            <button
              className="mx-2 flex items-center gap-2 rounded-lg bg-foreground/5 p-2.5 text-xs text-muted-foreground hover:bg-foreground/10 transition-colors cursor-pointer"
            />
          }
        >
          <span className="size-2 shrink-0 rounded-full bg-green-400" />
          <div className="flex flex-col items-start min-w-0">
            <span className="truncate font-medium text-foreground">{activeServer?.name ?? 'No server'}</span>
            <span className="truncate text-muted-foreground/70">{activeSession?.sessionName ?? 'No session'}</span>
          </div>
          <ChevronsUpDown strokeWidth={2.5} className="size-3.5 shrink-0 ml-auto text-muted-foreground" />
        </PopoverTrigger>
        <PopoverContent side="bottom" sideOffset={4} align="start" className="w-(--anchor-width) bg-card max-h-80 p-0  overflow-y-auto  border border-border">
          <div className="flex flex-col  space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-medium text-muted-foreground/60 px-2  uppercase tracking-wider">Servers</span>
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
                    'rounded-md transition-colors mx-1 mb-1',
                    server.id === activeServerId
                      ? 'bg-accent/60'
                      : 'hover:bg-accent/30'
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
                    <div className="flex items-center gap-2.5 w-full py-2 px-2.5 text-left">
                      <ChevronRight
                        className={cn(
                          "size-3.5 text-muted-foreground/60 transition-transform duration-200 shrink-0",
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
                  <div className="pb-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px]  px-2 font-medium text-muted-foreground/60 uppercase tracking-wider">Sessions</span>
                      <Button
                        onClick={handleNewSession}
                        size='icon-sm'
                        variant='ghost'
                      >
                        <Plus className="size-4" />
                      </Button>
                    </div>

                    {sessions.length > 0 ? (
                      <div className="flex flex-col px-1 gap-0.5">
                        {sessions.map((session: any) => (
                          <button
                            key={session.id}
                            onClick={() => handleSessionClick(session.id, session.name)}
                            className={cn(
                              "flex items-center gap-2 p-2.5 rounded-lg text-left transition-all",
                              activeSession?.sessionId === session.id
                                ? "bg-foreground/5 text-foreground shadow-sm"
                                : "text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                            )}
                          >
                            <div className={cn('size-2 rounded-full', activeSession?.sessionId === session.id ? 'bg-green-500' : 'bg-muted-foreground/20')}></div>
                            <span className="text-xs flex-1 truncate">{session.name}</span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[10px] text-muted-foreground/50 py-2 px-2.5 italic">
                        No sessions
                      </div>
                    )}
                  </div>
                </Accordion>
              ))}
            </div>

            {activeSession && (
              <>
                <div className="border-t border-border mx-2" />
                <button
                  onClick={clearActiveSession}
                  className="mx-1 mb-1 flex items-center gap-2 p-2 rounded-lg text-xs text-muted-foreground hover:bg-foreground/10 hover:text-destructive transition-colors"
                >
                  <X className="size-3.5" />
                  <span>Close session</span>
                </button>
              </>
            )}
          </div>
        </PopoverContent>
      </Popover>
      <AddServerDialog open={addServerOpen} onOpenChange={setAddServerOpen} />
    </>
  )
}
