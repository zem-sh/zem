import { Separator } from '@/components/ui/separator'
import { useQuery } from '@tanstack/react-query'
import { addonApi } from '@/lib/api'

interface AddonCommand {
  name: string
  description: string
  pane?: string
}

interface AddonEvent {
  type: string
}

interface AddonData {
  id: string
  name: string
  version: string
  description?: string
  author?: string
  panes?: string[]
  commands?: AddonCommand[]
  collections?: Array<{ id: string; name: string }>
  events?: AddonEvent[]
}

function AddonCard({ addon }: { addon: AddonData }) {
  const commands = addon.commands ?? []
  const paneCommands = commands.filter(c => c.pane)

  const paneGroups = new Map<string, AddonCommand[]>()
  for (const cmd of paneCommands) {
    const pane = cmd.pane!
    if (!paneGroups.has(pane)) paneGroups.set(pane, [])
    paneGroups.get(pane)!.push(cmd)
  }

  return (
    <div className="bg-card border border-border rounded-xl">
      <div className="p-3 border-b border-border">
        <div className="flex items-start justify-between">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-0.5">
              <h2 className="text-sm font-semibold text-foreground">{addon.name}</h2>
              <span className="text-[10px] text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded-md">{addon.version}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-muted-foreground font-mono">{addon.id}</span>
              {addon.author && (
                <>
                  <span className="text-muted-foreground">·</span>
                  <span className="text-[11px] text-muted-foreground">by {addon.author}</span>
                </>
              )}
            </div>
            {addon.description && (
              <p className="text-[11px] text-muted-foreground mt-1.5 leading-relaxed">{addon.description}</p>
            )}
          </div>
        </div>
      </div>

      <div className="p-3 space-y-3">
        <div>
          <h3 className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-2">Panes</h3>
          {addon.panes && addon.panes.length > 0 ? (
            <div className="space-y-2">
              {addon.panes.map(pane => (
                <div key={pane} className="flex items-center gap-3">
                  <span className="text-[11px] font-medium text-foreground bg-muted/50 px-2 py-1 rounded-md min-w-[60px] text-center">{pane}</span>
                  {paneGroups.has(pane) ? (
                    <div className="flex flex-wrap gap-1.5">
                      {paneGroups.get(pane)!.map(cmd => (
                        <span key={cmd.name} className="text-[11px] font-mono text-muted-foreground bg-muted/30 px-2 py-0.5 rounded">
                          {cmd.name}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[11px] text-muted-foreground italic">No commands</span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <span className="text-[11px] text-muted-foreground italic">No items</span>
          )}
        </div>

        <Separator />

        <div>
          <h3 className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-2">Events</h3>
          {addon.events && addon.events.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {addon.events.map((evt, i) => (
                <span key={i} className="text-[11px] text-muted-foreground bg-muted/30 px-2 py-0.5 rounded">{evt.type}</span>
              ))}
            </div>
          ) : (
            <span className="text-[11px] text-muted-foreground italic">No items</span>
          )}
        </div>

        <Separator />

        <div>
          <h3 className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-2">Collections</h3>
          {addon.collections && addon.collections.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {addon.collections.map(col => (
                <span key={col.id} className="text-[11px] text-muted-foreground bg-muted/30 px-2 py-0.5 rounded">{col.name}</span>
              ))}
            </div>
          ) : (
            <span className="text-[11px] text-muted-foreground italic">No items</span>
          )}
        </div>
      </div>
    </div>
  )
}

export function AddonsSettings() {
  const { data: addons, isLoading } = useQuery({
    queryKey: ['addons'],
    queryFn: () => addonApi.listInstalled(),
    staleTime: 60_000,
  })

  return (
    <div className="space-y-2">
      <h1 className="text-muted-foreground p-3 text-[11px]">ADDONS</h1>
      {isLoading ? (
        <div className="text-xs text-muted-foreground p-3">Loading addons...</div>
      ) : !addons || addons.length === 0 ? (
        <div className="text-xs text-muted-foreground p-3">No addons installed.</div>
      ) : (
        addons.map((addon: AddonData) => (
          <AddonCard key={addon.id} addon={addon} />
        ))
      )}
    </div>
  )
}
