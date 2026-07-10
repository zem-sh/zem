import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { getKeybindingGroups } from '@/lib/keybindings'

interface KeybindingGroup {
  label: string
  bindings: { keys: string[]; description: string }[]
}

function KeybindingRow({ binding }: { binding: { keys: string[]; description: string } }) {
  return (
    <div className="flex items-center justify-between py-1.5">
      <span className="text-xs text-foreground">{binding.description}</span>
      <KbdGroup>
        {binding.keys.map((key, i) => (
          <Kbd key={i}>{key}</Kbd>
        ))}
      </KbdGroup>
    </div>
  )
}

function KeybindingGroupSection({ group }: { group: KeybindingGroup }) {
  return (
    <div>
      <h3 className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider mb-1.5">{group.label}</h3>
      <div className="bg-card border border-border rounded-xl divide-y divide-border">
        {group.bindings.map((binding, i) => (
          <div key={i} className="px-3">
            <KeybindingRow binding={binding} />
          </div>
        ))}
      </div>
    </div>
  )
}

export function KeybindingsSettings() {
  const groups = getKeybindingGroups()

  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold mb-4">Keybindings</h2>
      {groups.map((group, i) => (
        <KeybindingGroupSection key={i} group={group} />
      ))}
    </div>
  )
}
