import { useMemo, useState, useCallback, useEffect, useRef } from 'react'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { useRegistrySnapshot, formatChord, type Binding } from '@zem-sh/keybinding'
import { Download01Icon, Edit03Icon, RotateCcwIcon, Search01Icon, Undo02Icon, Upload01Icon } from '@hugeicons/core-free-icons'
import { useDialogStore } from '@/store/dialog-store'
import { useKeymapStore } from '@/store/keymap-store'
import { useSettingsStore, DEFAULT_SEQUENCE_TIMEOUT_MS } from '@/store/settings-store'
import { useToast } from '@/components/toast-provider'
import { useRebind } from '@/lib/keybinding-rebind'
import { useKeymapPorting } from './keymap-import'
import { DialogSection, DialogRow, DialogSeparator } from '../shared'
import { LeaderConfig } from './leader-config'
import { KEYMAP_PRESETS, type KeymapProfile } from '@/lib/keymap-presets'
import {
  Icon,
  Input,
  Kbd,
  KbdGroup,
  Button,
  Switch,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@zem-sh/ui'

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
 * user override); `useRebind` records a new chord and saves it to the keymap
 * store, which re-keys the registry live, or drops the override back to default.
 */
function KeybindingRow({ binding, overridden }: { binding: Binding; overridden: boolean }) {
  const { rebind, reset } = useRebind(binding)

  return (
    <div data-dialog-item={`settings-keybinding:${binding.id}`} className="flex items-center justify-between py-1.5 hover:bg-muted/30 rounded-lg transition-colors group">
      <span className="text-[11px] text-foreground">{binding.description}</span>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon-sm" onClick={rebind} title="Rebind" className="group-hover:opacity-100 transition-opacity">
          <Icon icon={Edit03Icon} size="sm" className="text-muted-foreground hover:text-foreground" />
        </Button>
        <div className="bg-muted rounded">
          <ChordView binding={binding} />
        </div>
        {overridden && (

          <Button variant="ghost" size="icon-sm" onClick={reset} title="Reset to default" className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity">
            <Icon icon={RotateCcwIcon} size="sm" className="text-muted-foreground hover:text-foreground" />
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
      <div className="bg-muted rounded-xl divide-y divide-border overflow-hidden">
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
  const filterRef = useRef<HTMLInputElement>(null)
  const engine = getKeybindingEngine()
  const { bindings, overrides, conflicts } = useRegistrySnapshot(engine.registry)
  const overriddenIds = useMemo(() => new Set(Object.keys(overrides)), [overrides])
  const bindingById = useMemo(() => new Map<string, Binding>(bindings.map(b => [b.id, b])), [bindings])
  const profile = useKeymapStore(s => s.profile)
  const setProfile = useKeymapStore(s => s.setProfile)
  const leaderHintMode = useSettingsStore(s => s.leaderHintMode)
  const sequenceTimeoutMs = useSettingsStore(s => s.sequenceTimeoutMs)
  const noSequenceLimit = sequenceTimeoutMs <= 0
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

  // The filter carries a ⌘F hint, so make it true. This section only mounts
  // while the settings dialog is open on this tab, so the listener cannot
  // steal ⌘F from the rest of the app.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'f') return
      e.preventDefault()
      filterRef.current?.focus()
      filterRef.current?.select()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])

  const actions = (
    <>
      <Button variant="ghost" onClick={exportKeymap} className="gap-1.5">
        <Icon icon={Download01Icon} size="md" /> Export
      </Button>
      <Button variant="ghost" onClick={importKeymap} className="gap-1.5">
        <Icon icon={Upload01Icon} size="md" /> Import
      </Button>
      <Button variant="ghost" onClick={handleResetAll} disabled={!hasOverrides} className="gap-1.5">
        <Icon icon={Undo02Icon} size="md" /> Reset all
      </Button>
      <div className="w-40" data-dialog-item="settings-keybindings-filter">
        <Input
          ref={filterRef}
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Filter keybindings..."
          startAddon={<Icon icon={Search01Icon} size="md" />}
          endAddon={<Kbd>⌘F</Kbd>}
        />
      </div>
    </>
  )

  return (
    <DialogSection title="KEYBINDINGS" itemId="settings-keybindings" firstSection actions={actions}>
      <div className="px-1">
        <DialogRow
          label="Keybinding Preset"
          itemId="settings-keybindings-preset"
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
        <div className="pt-2" data-dialog-item="settings-keybindings-leader">
          <LeaderConfig />
        </div>
        <DialogSeparator />
        <DialogRow label="Leader Hints" itemId="settings-keybindings-leader-hints" description="How keybinding sequences are shown after the leader key">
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
        <DialogSeparator />
        <DialogRow
          label="Sequence Timeout"
          itemId="settings-keybindings-sequence-timeout"
          description="How long a pending key sequence waits for the next key. Turn on No limit to keep it open until you press Escape."
        >
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-muted-foreground">No limit</span>
            <Switch
              checked={noSequenceLimit}
              onCheckedChange={(checked) =>
                useSettingsStore.getState().setSequenceTimeoutMs(checked ? 0 : DEFAULT_SEQUENCE_TIMEOUT_MS)
              }
            />
            <Input
              type="number"
              min={0}
              step={50}
              disabled={noSequenceLimit}
              value={noSequenceLimit ? '' : sequenceTimeoutMs}
              placeholder="No limit"
              aria-label="Sequence timeout in milliseconds"
              onChange={(e) => {
                if (e.target.value === '') return
                const value = Number(e.target.value)
                if (Number.isFinite(value)) useSettingsStore.getState().setSequenceTimeoutMs(value)
              }}
              className="w-24"
            />
            <span className="text-[11px] text-muted-foreground">ms</span>
          </div>
        </DialogRow>
      </div>
      {conflicts.length > 0 && (
        <div className="rounded-xl bg-red-500/5 p-3">
          <h3 className="text-[11px] font-semibold text-red-700 dark:text-red-400 mb-1.5">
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
                  <div className="bg-muted px-1.5 py-0.5 rounded">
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
