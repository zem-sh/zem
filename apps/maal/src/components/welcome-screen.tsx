import { Settings, Plus } from 'lucide-react'
import { useTilingStore } from '@/store/tiling-store'
import { useSettingsStore } from '@/store/settings-store'
import { useServers } from '@/lib/queries'
import { workspaceApi } from '@/lib/api'
import { Button } from './ui/button'
import { Kbd } from './ui/kbd'
import { TrafficLights } from './traffic-lights'
import { cn } from '@/lib/utils'
import { Spinner } from '@mynaui/icons-react'

export function WelcomeScreen() {
  const setSettingsOpen = useSettingsStore(s => s.setOpen)
  const setSettingsTab = useSettingsStore(s => s.setTab)
  const refreshFromServer = useTilingStore(s => s.refreshFromServer)
  const { data: servers, isLoading } = useServers()

  const handleCreateWorkspace = async (serverUuid: string) => {
    try {
      await workspaceApi.create(serverUuid, `WS 1`)
      await refreshFromServer()
    } catch (e) {
      console.error('Failed to create workspace:', e)
    }
  }

  return (
    <div className='w-full'>
      <div data-tauri-drag-region className='flex px-3 py-3 justify-between'>
        <TrafficLights />
      </div>
      <div className="relative h-full w-full flex items-center justify-center overflow-hidden">
        <div className="relative z-10 max-w-lg w-full mx-auto py-6 text-center">
          {isLoading ? (
            <div className="text-sm flex items-center justify-center gap-2 text-muted-foreground">
              <Spinner className="size-4 text-muted-foreground animate-spin" />
              <span>Loading servers...</span>
            </div>
          ) : servers && servers.length > 0 ? (
            <div>
              <div className="flex items-center justify-between mt-4 mb-4 px-1">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Servers</span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6"
                  onClick={() => { setSettingsOpen(true); setSettingsTab('servers') }}
                >
                  <Plus className="size-3.5" />
                </Button>
              </div>
              {servers.map((server) => (
                <button
                  key={server.uuid}
                  onClick={() => handleCreateWorkspace(server.uuid)}
                  className={cn(
                    "w-full flex items-center gap-3 p-3 rounded-xl border border-border/60 bg-card/40 backdrop-blur",
                    "hover:bg-card/60 hover:border-border/80 transition-all duration-200",
                    "text-left group"
                  )}
                >
                  <div className={cn(
                    "size-2 rounded-full shrink-0",
                    server.status === 'connected' ? 'bg-green-400' : 'bg-muted-foreground/50'
                  )} />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">{server.name}</div>
                    <div className="text-xs text-muted-foreground truncate">
                      {server.host}:{server.port}
                    </div>
                  </div>
                  <Kbd className="opacity-0 group-hover:opacity-100 transition-opacity">
                    ⌘⇧N
                  </Kbd>
                </button>
              ))}
            </div>
          ) : (
            <div className="text-sm text-muted-foreground">No servers found</div>
          )}
        </div>
      </div>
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
