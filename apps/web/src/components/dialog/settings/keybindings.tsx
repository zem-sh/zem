import { useMemo, useState, useCallback } from 'react'
import { Icon } from '@zem-sh/pane'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { useRegistrySnapshot, formatChord, formatSeq, seqEquals, seqToSpec, type Binding } from '@zem-sh/keybinding'
import { HugeiconsIcon } from '@hugeicons/react'
import { Download01Icon, Edit03Icon, RotateCcwIcon, Search01Icon, TriangleAlertIcon, Undo02Icon, Upload01Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useDialogStore } from '@/store/dialog-store'
import { useKeymapStore } from '@/store/keymap-store'
import { useSettingsStore } from '@/store/settings-store'
import { useToast } from '@/components/toast-provider'
import { useKeymapPorting } from './keymap-import'
import { DialogSection, DialogRow, DialogSeparator } from '../shared'
import { LeaderConfig } from './leader-config'
import { KEYMAP_PRESETS, type KeymapProfile } from '@/lib/keymap-presets'

interface KeybindingGroup {
  label: string
  bindings: Binding[]
}

function ChordView({ binding }: { binding: Binding }) {
  return (
    <KbdGroup>
      {binding.keys.map((chord, i) => (
        <Kbd key={i}>{formatChord(chord).join('')}</Kbd>
      ))}
    </KbdGroup>
  )
}

/**
 * One rebindable row. The binding carries the *effective* sequence (default or
 * user override). Rebinding records a new chord, saving it to the keymap store,
 * which re-keys the registry live; reset drops the override back to the default.
 */
function KeybindingRow({ binding, overridden }: { binding: Binding; overridden: boolean }) {
  const engine = getKeybindingEngine()
  const showKeyCapture = useDialogStore(s => s.showKeyCapture)
  const setBinding = useKeymapStore(s => s.setBinding)
  const resetBinding = useKeymapStore(s => s.resetBinding)
  const { showToast } = useToast()

  const handleRebind = useCallback(async () => {
    const recorded = await showKeyCapture({
      label: binding.description,
      current: binding.keys,
    })
    if (!recorded) return
    const pretty = formatSeq(recorded).join('')
    const clashes = engine.registry
      .all()
      .filter(b => b.id !== binding.id && b.scope === binding.scope && seqEquals(b.keys, recorded))
      .map(b => b.description)
    if (clashes.length > 0) {
      showToast({
        title: 'Keybinding conflict',
        description: `${pretty} is already bound to "${clashes.join('", "')}".`,
        status: 'error',
        action: {
          label: 'Bind anyway',
          onClick: () => setBinding(binding.id, seqToSpec(recorded)),
        },
      })
      return
    }
    setBinding(binding.id, seqToSpec(recorded))
  }, [binding, engine, showKeyCapture, setBinding, showToast])

  const handleReset = useCallback(() => {
    resetBinding(binding.id)
  }, [binding.id, resetBinding])

  return (
    <div className="flex items-center justify-between py-1.5 hover:bg-muted/30 rounded-lg transition-colors group">
      <span className="text-[11px] text-foreground">{binding.description}</span>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon-sm" onClick={handleRebind} title="Rebind" className="group-hover:opacity-100 transition-opacity">
          <HugeiconsIcon icon={Edit03Icon} className="size-3 text-muted-foreground hover:text-foreground" />
        </Button>
        <div className="bg-background/40 rounded border border-border/40">
          <ChordView binding={binding} />
        </div>
        {overridden && (

          <Button variant="ghost" size="icon-sm" onClick={handleReset} title="Reset to default" className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity">
            <HugeiconsIcon icon={RotateCcwIcon} className="size-3 text-muted-foreground hover:text-foreground" />
          </Button>
        )}
      </div>
    </div>
  )
}

function KeybindingGroupSection({ group, overriddenIds }: { group: KeybindingGroup; overriddenIds: Set<string> }) {
  return (
    <div className="space-y-1">
      <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wider px-1">{group.label}</h3>
      <div className="bg-background border border-border rounded-xl divide-y divide-border overflow-hidden">
        {group.bindings.map((binding, i) => (
          <div key={i} className="px-3">
            <KeybindingRow binding={binding} overridden={overriddenIds.has(binding.id)} />
          </div>
        ))}
      </div>
    </div>
  )
}

export function KeybindingsSettings() {
  const [search, setSearch] = useState('')
  const engine = getKeybindingEngine()
  const { bindings, overrides, conflicts } = useRegistrySnapshot(engine.registry)
  const overriddenIds = useMemo(() => new Set(Object.keys(overrides)), [overrides])
  const bindingById = useMemo(() => new Map<string, Binding>(bindings.map(b => [b.id, b])), [bindings])
  const profile = useKeymapStore(s => s.profile)
  const setProfile = useKeymapStore(s => s.setProfile)
  const leaderHintMode = useSettingsStore(s => s.leaderHintMode)
  const resetAll = useKeymapStore(s => s.resetAll)
  const showConfirm = useDialogStore(s => s.showConfirm)
  const { showToast } = useToast()
  const { exportKeymap, importKeymap } = useKeymapPorting()
  const hasOverrides = overriddenIds.size > 0

  const groups = useMemo(() => {
    const groupMap = new Map<string, Binding[]>()
    for (const binding of bindings) {
      const label = binding.group || 'General'
      const group = groupMap.get(label) ?? []
      group.push(binding)
      groupMap.set(label, group)
    }
    return Array.from(groupMap.entries()).map(([label, groupBindings]) => ({
      label,
      bindings: groupBindings,
    }))
  }, [bindings])

  const filtered = useMemo(() => {
    if (!search.trim()) return groups
    const q = search.toLowerCase()
    return groups
      .map(group => ({
        ...group,
        bindings: group.bindings.filter(
          b =>
            b.description.toLowerCase().includes(q) ||
            b.keys.some(c => formatChord(c).join('').toLowerCase().includes(q)),
        ),
      }))
      .filter(group => group.bindings.length > 0)
  }, [groups, search])

  const handleResetAll = useCallback(async () => {
    const ok = await showConfirm({
      title: 'Reset all keybindings',
      message: 'This restores every shortcut to its default. Your current customizations will be lost.',
    })
    if (ok) {
      resetAll()
      showToast({ title: 'Keybindings reset', description: 'All shortcuts restored to defaults.', status: 'success' })
    }
  }, [resetAll, showConfirm, showToast])

  const handleProfileChange = useCallback((value: string) => {
    setProfile(value as KeymapProfile)
    showToast({
      title: `${value === 'custom' ? 'Custom' : value === 'vim' ? 'Vim' : 'Emacs'} keybindings selected`,
      description: value === 'custom'
        ? 'Your keybindings are now editable and will be saved automatically.'
        : 'The preset has been applied immediately.',
      status: 'success',
    })
  }, [setProfile, showToast])

  const actions = (
    <div className="flex items-center gap-2">
      <Button variant="ghost" size="sm" onClick={exportKeymap} className="gap-1.5 text-[11px]">
        <HugeiconsIcon icon={Download01Icon} className="size-3.5" /> Export
      </Button>
      <Button variant="ghost" size="sm" onClick={importKeymap} className="gap-1.5 text-[11px]">
        <HugeiconsIcon icon={Upload01Icon} className="size-3.5" /> Import
      </Button>
      <Button variant="ghost" size="sm" onClick={handleResetAll} disabled={!hasOverrides} className="gap-1.5 text-[11px]">
        <HugeiconsIcon icon={Undo02Icon} className="size-3.5" /> Reset all
      </Button>
      <div className="relative">
        <Icon
          icon={Search01Icon}
          size="md"
          className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground"
        />
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Filter keybindings..."
          className="h-7 w-40 rounded-lg border border-border bg-muted/50 pl-7 pr-2 text-[11px] text-foreground placeholder:text-muted-foreground outline-none focus:ring-1 focus:ring-ring focus:border-primary/50 transition-all"
        />
      </div>
    </div>
  )

  return (
    <DialogSection title="KEYBINDINGS" actions={actions} className="p-1">
      <div className="mb-3 px-1">
        <DialogRow
          label="Keybinding Preset"
          description={profile === 'custom'
            ? 'Custom bindings are saved automatically as you edit.'
            : 'Choose a style; editing any shortcut switches to Custom.'}
        >
          <Select value={profile} onValueChange={handleProfileChange}>
            <SelectTrigger className="w-45">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {KEYMAP_PRESETS.map(preset => (
                  <SelectItem key={preset.id} value={preset.id}>{preset.label}</SelectItem>
                ))}
                <SelectItem value="custom">Custom</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </DialogRow>
        <DialogSeparator />
        <div className="pt-2">
          <LeaderConfig />
        </div>
        <DialogSeparator />
        <DialogRow label="Leader Hints" description="How keybinding sequences are shown after the leader key">
          <Select value={leaderHintMode} onValueChange={(value) => useSettingsStore.getState().setLeaderHintMode(value as typeof leaderHintMode)}>
            <SelectTrigger className="w-45">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="disabled">Disabled</SelectItem>
                <SelectItem value="compact">Compact</SelectItem>
                <SelectItem value="full">Full</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </DialogRow>
      </div>
      {conflicts.length > 0 && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-3">
          <h3 className="flex items-center gap-1.5 text-[11px] font-semibold text-red-700 dark:text-red-400 mb-1.5">
            <Icon icon={TriangleAlertIcon} size="md" />
            {conflicts.length} conflicting shortcut{conflicts.length === 1 ? '' : 's'}
          </h3>
          <ul className="space-y-1">
            {conflicts.map((c, i) => {
              const a = bindingById.get(c.bindingId)?.description ?? c.bindingId
              const b = bindingById.get(c.clashesWith)?.description ?? c.clashesWith
              return (
                <li key={i} className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="text-foreground">{a}</span>
                  <span className="text-muted-foreground">clashes with</span>
                  <span className="text-foreground">{b}</span>
                  <span className="text-muted-foreground">on</span>
                  <div className="bg-background/60 px-1.5 py-0.5 rounded border border-border/40">
                    <KbdGroup>
                      {c.keys.map((chord, j) => (
                        <Kbd key={j}>{formatChord(chord).join('')}</Kbd>
                      ))}
                    </KbdGroup>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {filtered.map((group, i) => (
        <KeybindingGroupSection key={i} group={group} overriddenIds={overriddenIds} />
      ))}
      {filtered.length === 0 && (
        <div className="py-6 text-center">
          <p className="text-[11px] text-muted-foreground">No keybindings match your search.</p>
        </div>
      )}
    </DialogSection>
  )
}
