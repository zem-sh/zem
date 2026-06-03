import { FolderKanban, Terminal, FileText, Sparkles, Settings } from 'lucide-react'
import { useTilingStore } from '@/store/tiling-store'
import { useSettingsStore } from '@/store/settings-store'
import { Button } from './ui/button'
import { Kbd } from './ui/kbd'
import { TrafficLights } from './traffic-lights'

export function WelcomeScreen() {
  const newWorkspace = useTilingStore(s => s.newWorkspace)
  const setSettingsOpen = useSettingsStore(s => s.setOpen)
  const setSettingsTab = useSettingsStore(s => s.setTab)

  return (
    <div className='w-full'>
      <div data-tauri-drag-region className='flex px-3 py-3 justify-between'>
        <TrafficLights />
      </div>
      <div className="relative h-full w-full flex items-center justify-center overflow-hidden">
        <div className="relative z-10 max-w-xl w-full mx-auto px-8 py-12 text-center">
          <div className="mb-6 inline-flex items-center justify-center size-14 rounded-2xl bg-gradient-to-br from-foreground/10 to-foreground/5 border border-border/60 shadow-sm">
            <Sparkles className="size-6 text-foreground/70" />
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">Welcome to Maal</h1>
          <p className="mt-3 text-muted-foreground text-sm leading-relaxed">
            A tiling workspace for terminals, files, agents, and more.
            <br />
            Create a workspace to get started.
          </p>

          <div className="mt-8 flex items-center justify-center">
            <Button onClick={newWorkspace} size="lg" className="gap-2 pr-1.5">
              <span>New workspace</span>
              <Kbd>
                ⌘⇧N
              </Kbd>
            </Button>
          </div>

          <div className="mt-12 grid grid-cols-3 gap-3 text-left">
            <div className="rounded-xl border border-border/60 bg-card/40 backdrop-blur p-3">
              <Terminal className="size-4 text-muted-foreground" />
              <div className="mt-2 text-xs font-medium">Terminals</div>
              <div className="text-[10px] text-muted-foreground/70">Tiled, resizable</div>
            </div>
            <div className="rounded-xl border border-border/60 bg-card/40 backdrop-blur p-3">
              <FileText className="size-4 text-muted-foreground" />
              <div className="mt-2 text-xs font-medium">File explorer</div>
              <div className="text-[10px] text-muted-foreground/70">Side by side</div>
            </div>
            <div className="rounded-xl border border-border/60 bg-card/40 backdrop-blur p-3">
              <FolderKanban className="size-4 text-muted-foreground" />
              <div className="mt-2 text-xs font-medium">Workspaces</div>
              <div className="text-[10px] text-muted-foreground/70">Group your panes</div>
            </div>
          </div>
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
