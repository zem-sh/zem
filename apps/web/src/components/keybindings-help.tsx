import { useState, useEffect, useMemo } from 'react'
import { Icon } from '@zem-sh/pane'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { useRegistrySnapshot, formatChord } from '@zem-sh/keybinding'

import { Search01Icon } from '@hugeicons/core-free-icons'

function KeybindingRow({ binding }: { binding: { keys: string[]; description: string } }) {
  return (
    <div className="flex items-center justify-between py-1">
      <span className="text-xs text-foreground">{binding.description}</span>
      <KbdGroup>
        {binding.keys.map((key, i) => (
          <Kbd key={i}>{key}</Kbd>
        ))}
      </KbdGroup>
    </div>
  )
}

export function KeybindingsHelp({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [search, setSearch] = useState('')
  const engine = getKeybindingEngine()
  // Live registry: panes install asynchronously, so the dialog must re-render
  // when bindings appear rather than snapshotting once.
  const { bindings } = useRegistrySnapshot(engine.registry)

  const groups = useMemo(() => {
    const groupMap = new Map<string, { keys: string[]; description: string }[]>()
    for (const binding of bindings) {
      const keys = binding.keys.map(chord => formatChord(chord).join(''))
      const label = binding.group || 'General'
      const group = groupMap.get(label) ?? []
      group.push({ keys, description: binding.description })
      groupMap.set(label, group)
    }
    return Array.from(groupMap.entries()).map(([label, bindings]) => ({
      label,
      bindings,
    }))
  }, [bindings])

  useEffect(() => {
    if (!open) setSearch('')
  }, [open])

  const filtered = useMemo(() => {
    if (!search.trim()) return groups
    const q = search.toLowerCase()
    return groups
      .map(group => ({
        ...group,
        bindings: group.bindings.filter(
          b =>
            b.description.toLowerCase().includes(q) ||
            b.keys.some(k => k.toLowerCase().includes(q))
        ),
      }))
      .filter(group => group.bindings.length > 0)
  }, [groups, search])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl h-[calc(70vh/var(--app-zoom))] overflow-hidden flex flex-col p-0 gap-0 bg-background" showCloseButton>
        <DialogTitle className="sr-only">Keybindings</DialogTitle>
        <div className="flex items-center gap-2 p-4 shrink-0">
          <h2 className="text-sm font-semibold">Keyboard Shortcuts</h2>

          <div className='flex-1 flex justify-end mr-8'>
            <div className="relative">
              <Icon
                icon={Search01Icon}
                size="md"
                className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Filter..."
                className="h-7 w-48 rounded-lg border border-border bg-muted/50 pl-7 pr-2 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
          </div>
        </div>
        <div className="flex-1 overflow-auto px-4 scrollbar-none">
          <div className="grid grid-cols-2 gap-4">
            {filtered.map((group, i) => (
              <div key={i}>
                <h3 className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">{group.label}</h3>
                <div className="bg-card border border-border rounded-xl divide-y divide-border">
                  {group.bindings.map((binding, j) => (
                    <div key={j} className="px-3">
                      <KeybindingRow binding={binding} />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {filtered.length === 0 && (
            <p className="text-xs text-muted-foreground text-center mt-8">No keybindings match your search.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}