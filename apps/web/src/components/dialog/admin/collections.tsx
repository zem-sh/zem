import { useState, useEffect, useCallback, useMemo } from 'react'
import {
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowUp01Icon,
  Cancel01Icon,
  ChevronRightIcon,
  Delete02Icon,
  FilterHorizontalIcon,
  MoreHorizontalIcon,
  PlusIcon,
  RefreshIcon,
  SaveIcon,
} from '@hugeicons/core-free-icons'
import { collectionApi, type Collection, type CollectionRule, type AddonMeta } from '@/lib/api'
import { DialogSection, DialogSeparator } from '../shared'
import { LoadingIndicator } from '@/components/loading-indicator'
import { useToast } from '@/components/toast-provider'
import { useCollectionStore } from '@/store/collection-store'
import { cn } from '@/lib/utils'
import {
  Icon,
  Switch,
  Button,
  Input,
  Field,
  FieldLabel,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Popover,
  PopoverArrow,
  PopoverContent,
  PopoverFooter,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@zem-sh/ui'

interface CollectionsPanelProps {
  addons: AddonMeta[]
}

const ANY_VALUE = '__any__'

const PANE_STATUSES = ['idle', 'running', 'working', 'blocked', 'done', 'error', 'success'] as const

const RULE_FIELDS: { value: string; label: string }[] = [
  { value: ANY_VALUE, label: 'Any pane' },
  { value: 'kind', label: 'Pane kind' },
  { value: 'cwd', label: 'Working directory' },
  { value: 'name', label: 'Pane name' },
  { value: 'status', label: 'Pane status' },
  { value: 'extra', label: 'Extra field' },
]

type DraftRule = CollectionRule

function ruleFieldMode(matchKey: string): string {
  const key = matchKey.trim()
  if (key === '') return ANY_VALUE
  if (key.startsWith('extra.')) return 'extra'
  if (key === 'kind' || key === 'cwd' || key === 'name' || key === 'status') {
    return key
  }
  return 'custom'
}

function ruleError(rule: DraftRule): string | null {
  if (!rule.addon_id) return 'Choose an add-on for this rule.'
  const key = rule.match_key.trim()
  if (key.startsWith('extra.') && !key.slice('extra.'.length).trim()) {
    return 'Enter the extra field path to match.'
  }
  return null
}

function describeRule(rule: DraftRule, addon?: AddonMeta): string {
  const addonLabel = addon?.name || rule.addon_name || 'the selected add-on'
  const key = rule.match_key.trim()
  const value = rule.match_value
  const mode = ruleFieldMode(rule.match_key)
  if (mode === ANY_VALUE) return `Matches every pane from ${addonLabel}.`
  if (mode === 'extra') {
    const path = key.slice('extra.'.length)
    if (!path) return 'Enter the extra field path to match.'
    return value
      ? `Matches ${addonLabel} panes where extra.${path} is "${value}".`
      : `Matches ${addonLabel} panes that have extra.${path}.`
  }
  switch (mode) {
    case 'kind': {
      if (!value) return `Matches ${addonLabel} panes of any kind.`
      const paneName = addon?.panes.find(p => p.id === value)?.name
      return paneName
        ? `Matches ${addonLabel} panes of kind "${paneName}".`
        : `Matches ${addonLabel} panes of kind "${value}".`
    }
    case 'cwd':
      return value
        ? `Matches ${addonLabel} panes whose working directory is "${value}".`
        : `Matches ${addonLabel} panes with a working directory.`
    case 'name':
      return value ? `Matches ${addonLabel} panes named "${value}".` : `Matches ${addonLabel} panes with a name.`
    case 'status':
      return value ? `Matches ${addonLabel} panes with status "${value}".` : `Matches ${addonLabel} panes with any status.`
    default:
      return `Unsupported key "${key}" — this rule never matches. Pick a field above.`
  }
}

function serializeRules(rules: DraftRule[]) {
  return JSON.stringify(
    rules.map(r => ({ addon_id: r.addon_id, match_key: r.match_key, match_value: r.match_value })),
  )
}

export function CollectionsPanel({ addons }: CollectionsPanelProps) {
  const { showToast } = useToast()
  const [collections, setCollections] = useState<Collection[]>([])
  const [loading, setLoading] = useState(true)
  const [newName, setNewName] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    try {
      setCollections(await collectionApi.list())
    } catch {
      showToast({ title: 'Failed to load collections', status: 'error' })
    } finally {
      setLoading(false)
    }
  }, [showToast])

  useEffect(() => {
    load()
  }, [load])

  const notifyChanged = () => useCollectionStore.getState().refresh()

  const handleCreate = async () => {
    const name = newName.trim()
    if (!name) return
    setCreating(true)
    try {
      await collectionApi.create(name)
      setNewName('')
      setCreateOpen(false)
      await load()
      notifyChanged()
    } catch {
      showToast({ title: 'Failed to create collection', status: 'error' })
    } finally {
      setCreating(false)
    }
  }

  const handleToggleEnabled = async (c: Collection) => {
    try {
      await collectionApi.update(c.id, { enabled: !c.enabled })
      await load()
      notifyChanged()
    } catch {
      showToast({ title: 'Failed to update collection', status: 'error' })
    }
  }

  const handleDelete = async (c: Collection) => {
    try {
      await collectionApi.remove(c.id)
      await load()
      notifyChanged()
    } catch {
      showToast({ title: 'Failed to delete collection', status: 'error' })
    }
  }

  const toggleExpanded = (id: string) => {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  if (loading) {
    return <DialogSection title="COLLECTIONS" itemId="admin-collections" firstSection loading><div /></DialogSection>
  }

  const userCollections = collections.filter(c => c.managed_by === 'user')
  const addonCollections = collections.filter(c => c.managed_by === 'addon')

  return (
    <DialogSection
      title="COLLECTIONS"
      description="Collections group panes and auto-assign them with rules."
      itemId="admin-collections"
      firstSection
      actions={
        <Popover open={createOpen} onOpenChange={setCreateOpen}>
          <PopoverTrigger render={<Button variant="ghost" />}>
            <Icon icon={PlusIcon} size="md" /> Add Collection
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 p-0 gap-0">
            <PopoverArrow />
            <PopoverHeader>
              <PopoverTitle>New Collection</PopoverTitle>
            </PopoverHeader>
            <div className="p-3">
              <Field orientation="vertical">
                <FieldLabel>Name</FieldLabel>
                <Input
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') handleCreate() }}
                  placeholder="e.g. Web work"
                  autoFocus
                />
              </Field>
            </div>
            <PopoverFooter>
              <Button variant="outline" onClick={() => { setCreateOpen(false); setNewName('') }}>
                Cancel
              </Button>
              <Button onClick={handleCreate} disabled={!newName.trim() || creating}>
                {creating ? <LoadingIndicator size="sm" /> : 'Create'}
              </Button>
            </PopoverFooter>
          </PopoverContent>
        </Popover>
      }
    >
      {collections.length === 0 && (
        <p className="text-xs text-muted-foreground p-2">No collections yet.</p>
      )}

      {userCollections.length > 0 && (
        <div>
          {userCollections.map((c, i) => (
            <div key={c.id}>
              {i > 0 && <DialogSeparator />}
              <UserCollectionCard
                collection={c}
                addons={addons}
                expanded={expanded.has(c.id)}
                onToggle={() => toggleExpanded(c.id)}
                onToggleEnabled={() => handleToggleEnabled(c)}
                onDelete={() => handleDelete(c)}
                onChanged={async () => { await load(); notifyChanged() }}
              />
            </div>
          ))}
        </div>
      )}

      {userCollections.length > 0 && addonCollections.length > 0 && <DialogSeparator />}

      {addonCollections.length > 0 && (
        <div>
          {addonCollections.map((c, i) => (
            <div key={c.id}>
              {i > 0 && <DialogSeparator />}
              <CollectionRow
                collection={c}
                onToggleEnabled={() => handleToggleEnabled(c)}
              />
            </div>
          ))}
        </div>
      )}
    </DialogSection>
  )
}

function UserCollectionCard({
  collection,
  addons,
  expanded,
  onToggle,
  onToggleEnabled,
  onDelete,
  onChanged,
}: {
  collection: Collection
  addons: AddonMeta[]
  expanded: boolean
  onToggle: () => void
  onToggleEnabled: () => void
  onDelete: () => void
  onChanged: () => Promise<void>
}) {
  const { showToast } = useToast()
  const [renaming, setRenaming] = useState(false)
  const [nameDraft, setNameDraft] = useState(collection.name)
  const [rules, setRules] = useState<DraftRule[] | null>(null)
  const [savedRules, setSavedRules] = useState<DraftRule[] | null>(null)
  const [rulesLoading, setRulesLoading] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [reloadNonce, setReloadNonce] = useState(0)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!renaming) setNameDraft(collection.name)
  }, [collection.name, renaming])

  useEffect(() => {
    if (!expanded || rules !== null) return
    let cancelled = false
    setRulesLoading(true)
    setLoadError(false)
    collectionApi.getRules(collection.id)
      .then(data => {
        if (cancelled) return
        setRules(data)
        setSavedRules(data.map(r => ({ ...r })))
      })
      .catch(() => {
        if (cancelled) return
        setLoadError(true)
        showToast({ title: 'Failed to load rules', status: 'error' })
      })
      .finally(() => {
        if (!cancelled) setRulesLoading(false)
      })
    return () => { cancelled = true }
  }, [expanded, rules, reloadNonce, collection.id, showToast])

  const commitRename = async () => {
    const name = nameDraft.trim()
    if (!name || name === collection.name) {
      setRenaming(false)
      setNameDraft(collection.name)
      return
    }
    try {
      await collectionApi.update(collection.id, { name })
      await onChanged()
      setRenaming(false)
    } catch {
      showToast({ title: 'Failed to rename collection', status: 'error' })
    }
  }

  const dirty = rules !== null && savedRules !== null && serializeRules(rules) !== serializeRules(savedRules)
  const hasErrors = rules?.some(rule => ruleError(rule) !== null) ?? false

  const handleSaveRules = async () => {
    if (!rules || hasErrors) return
    setSaving(true)
    try {
      await collectionApi.updateRules(collection.id, rules)
      setSavedRules(rules.map(r => ({ ...r })))
      await onChanged()
      showToast({ title: 'Rules saved', status: 'success' })
    } catch {
      showToast({ title: 'Failed to save rules', status: 'error' })
    } finally {
      setSaving(false)
    }
  }

  const discardRules = () => {
    setRules(savedRules ? savedRules.map(r => ({ ...r })) : [])
  }

  const addRule = () => {
    const addon = addons[0]
    const firstPane = addon?.panes[0]
    setRules(prev => [...(prev ?? []), {
      addon_id: addon?.id ?? '',
      addon_name: addon?.name,
      match_key: firstPane ? 'kind' : '',
      match_value: firstPane?.id ?? '',
    }])
  }

  const updateRule = (idx: number, patch: Partial<DraftRule>) => {
    setRules(prev => (prev ?? []).map((r, i) => i === idx ? { ...r, ...patch } : r))
  }

  const removeRule = (idx: number) => {
    setRules(prev => (prev ?? []).filter((_, i) => i !== idx))
  }

  const moveRule = (idx: number, delta: number) => {
    setRules(prev => {
      if (!prev) return prev
      const target = idx + delta
      if (target < 0 || target >= prev.length) return prev
      const next = [...prev]
      const [item] = next.splice(idx, 1)
      next.splice(target, 0, item)
      return next
    })
  }

  return (
    <CollectionRow
      collection={collection}
      expanded={expanded}
      onToggle={onToggle}
      onToggleEnabled={onToggleEnabled}
      nameArea={renaming ? (
        <div className="flex flex-1 min-w-0 items-center gap-1.5">
          <Input
            value={nameDraft}
            onChange={e => setNameDraft(e.target.value)}
            className="w-40"
            autoFocus
            onKeyDown={e => {
              if (e.key === 'Enter') commitRename()
              if (e.key === 'Escape') { setRenaming(false); setNameDraft(collection.name) }
            }}
          />
          <Button variant="ghost" size="icon" onClick={commitRename} title="Save name">
            <Icon icon={SaveIcon} size="md" />
          </Button>
          <Button variant="ghost" size="icon" onClick={() => { setRenaming(false); setNameDraft(collection.name) }} title="Cancel">
            <Icon icon={Cancel01Icon} size="md" />
          </Button>
        </div>
      ) : undefined}
      actions={
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" aria-label="Collection actions" />}>
            <Icon icon={MoreHorizontalIcon} size="md" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setRenaming(true)}>Rename</DropdownMenuItem>
            <DropdownMenuItem onClick={onDelete} className="text-destructive">Delete</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
    >
      {expanded && (
        <div className="mx-2 mb-2 space-y-3 rounded-lg bg-muted p-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5">
                <Icon icon={FilterHorizontalIcon} size="sm" className="text-muted-foreground" />
                <h3 className="text-xs font-medium">Membership rules</h3>
              </div>
              <p className="text-[11px] leading-snug text-muted-foreground">
                Panes from the chosen add-on join this collection when they match any rule below.
                Rules are evaluated in order, top to bottom.
              </p>
            </div>
            {rules && rules.length > 0 && (
              <Button variant="secondary" onClick={addRule} disabled={addons.length === 0}>
                <Icon icon={PlusIcon} size="sm" /> Add rule
              </Button>
            )}
          </div>

          {(rulesLoading || (rules === null && !loadError)) && (
            <div className="flex items-center justify-center rounded-lg bg-card py-8">
              <LoadingIndicator size="md" />
            </div>
          )}

          {!rulesLoading && loadError && rules === null && (
            <div className="flex flex-col items-center gap-2 rounded-lg bg-card px-4 py-6 text-center">
              <Icon icon={AlertCircleIcon} size="md" className="text-destructive" />
              <p className="text-xs text-muted-foreground">Couldn't load this collection's rules.</p>
              <Button variant="secondary" onClick={() => setReloadNonce(n => n + 1)}>
                <Icon icon={RefreshIcon} size="sm" /> Retry
              </Button>
            </div>
          )}

          {!rulesLoading && rules !== null && (
            <>
              {rules.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-lg bg-card px-4 py-6 text-center">
                  <div className="flex size-9 items-center justify-center rounded-xl bg-muted">
                    <Icon icon={FilterHorizontalIcon} size="md" className="text-muted-foreground" />
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-xs font-medium">No rules yet</p>
                    <p className="max-w-xs text-[11px] leading-snug text-muted-foreground">
                      Add a rule to automatically place matching panes into this collection.
                    </p>
                  </div>
                  <Button variant="secondary" onClick={addRule} disabled={addons.length === 0}>
                    <Icon icon={PlusIcon} size="sm" /> Add rule
                  </Button>
                  {addons.length === 0 && (
                    <p className="text-[11px] text-muted-foreground">
                      Install an add-on to create rules for its panes.
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {rules.map((rule, idx) => (
                    <RuleCard
                      key={`${rule.id ?? 'new'}-${idx}`}
                      rule={rule}
                      index={idx}
                      total={rules.length}
                      addons={addons}
                      onChange={patch => updateRule(idx, patch)}
                      onRemove={() => removeRule(idx)}
                      onMove={delta => moveRule(idx, delta)}
                    />
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3">
                <p className="text-[11px] text-muted-foreground">
                  {saving
                    ? 'Saving rules…'
                    : dirty
                      ? 'You have unsaved rule changes.'
                      : rules.length === 0
                        ? 'No rules configured.'
                        : `${rules.length} ${rules.length === 1 ? 'rule' : 'rules'} configured.`}
                </p>
                <div className="flex items-center gap-1.5">
                  {dirty && (
                    <Button variant="ghost" onClick={discardRules} disabled={saving}>
                      Discard
                    </Button>
                  )}
                  <Button onClick={handleSaveRules} disabled={!dirty || saving || hasErrors}>
                    {saving ? <LoadingIndicator size="sm" /> : <Icon icon={SaveIcon} size="md" />}
                    Save rules
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </CollectionRow>
  )
}

function RuleCard({
  rule,
  index,
  total,
  addons,
  onChange,
  onRemove,
  onMove,
}: {
  rule: DraftRule
  index: number
  total: number
  addons: AddonMeta[]
  onChange: (patch: Partial<DraftRule>) => void
  onRemove: () => void
  onMove: (delta: number) => void
}) {
  const addonOptions = useMemo(() => {
    const list = addons.map(a => ({ id: a.id, name: a.name }))
    if (rule.addon_id && !list.some(a => a.id === rule.addon_id)) {
      list.push({ id: rule.addon_id, name: rule.addon_name || rule.addon_id })
    }
    return list
  }, [addons, rule.addon_id, rule.addon_name])

  const addon = addons.find(a => a.id === rule.addon_id)
  const mode = ruleFieldMode(rule.match_key)
  const error = ruleError(rule)
  // Unknown keys from older data stay visible so editing a rule never silently
  // drops them; the server treats any key it doesn't know as never matching.
  const fieldOptions = mode === 'custom'
    ? [...RULE_FIELDS, { value: 'custom', label: `Unsupported key (${rule.match_key})` }]
    : RULE_FIELDS

  const handleModeChange = (value: string) => {
    if (value === ANY_VALUE) {
      onChange({ match_key: '', match_value: '' })
    } else if (value === 'extra') {
      onChange({ match_key: 'extra.', match_value: '' })
    } else if (value === 'custom') {
      return
    } else {
      onChange({ match_key: value, match_value: '' })
    }
  }

  const handleAddonChange = (value: string) => {
    const nextAddon = addons.find(a => a.id === value)
    const nextName = nextAddon?.name ?? addonOptions.find(a => a.id === value)?.name
    const nextValue =
      mode === 'kind' &&
        rule.match_value &&
        nextAddon &&
        nextAddon.panes.length > 0 &&
        !nextAddon.panes.some(p => p.id === rule.match_value)
        ? ''
        : rule.match_value
    onChange({ addon_id: value, addon_name: nextName, match_value: nextValue })
  }

  const trimmedKey = rule.match_key.trim()
  const extraPath = mode === 'extra' ? trimmedKey.slice('extra.'.length) : ''

  const valueControl = (() => {
    if (mode === ANY_VALUE) return null

    if (mode === 'kind') {
      const panes = addon?.panes ?? []
      if (panes.length === 0) {
        return (
          <Input
            value={rule.match_value}
            onChange={e => onChange({ match_value: e.target.value })}
            placeholder="e.g. sh.zem.base:terminal"
            aria-label="Pane kind"
            className="font-mono"
          />
        )
      }
      const hasValue = rule.match_value === '' || panes.some(p => p.id === rule.match_value)
      return (
        <Select
          value={rule.match_value || ANY_VALUE}
          onValueChange={v => onChange({ match_value: String(v) === ANY_VALUE ? '' : String(v) })}
        >
          <SelectTrigger className="w-full" aria-label="Pane kind">
            <SelectValue placeholder="Any kind" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY_VALUE}>Any kind</SelectItem>
            {panes.map(pane => (
              <SelectItem key={pane.id} value={pane.id}>{pane.name}</SelectItem>
            ))}
            {!hasValue && (
              <SelectItem value={rule.match_value}>{rule.match_value}</SelectItem>
            )}
          </SelectContent>
        </Select>
      )
    }

    if (mode === 'status') {
      const statuses = PANE_STATUSES as readonly string[]
      const hasValue = rule.match_value === '' || statuses.includes(rule.match_value)
      return (
        <Select
          value={rule.match_value || ANY_VALUE}
          onValueChange={v => onChange({ match_value: String(v) === ANY_VALUE ? '' : String(v) })}
        >
          <SelectTrigger className="w-full" aria-label="Pane status">
            <SelectValue placeholder="Any status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY_VALUE}>Any status</SelectItem>
            {statuses.map(status => (
              <SelectItem key={status} value={status}>{status}</SelectItem>
            ))}
            {!hasValue && (
              <SelectItem value={rule.match_value}>{rule.match_value}</SelectItem>
            )}
          </SelectContent>
        </Select>
      )
    }

    if (mode === 'extra') {
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="flex items-center gap-2">
            <span className="shrink-0 font-mono text-xs text-muted-foreground">extra.</span>
            <Input
              value={extraPath}
              onChange={e => onChange({ match_key: `extra.${e.target.value}` })}
              placeholder="agent"
              aria-label="Extra field path"
              className="font-mono"
            />
          </div>
          <Input
            value={rule.match_value}
            onChange={e => onChange({ match_value: e.target.value })}
            placeholder="Value (empty matches any)"
            aria-label="Match value"
          />
        </div>
      )
    }

    if (mode === 'custom') {
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          <Input
            value={rule.match_key}
            onChange={e => onChange({ match_key: e.target.value })}
            placeholder="Match key"
            aria-label="Match key"
            className="font-mono"
          />
          <Input
            value={rule.match_value}
            onChange={e => onChange({ match_value: e.target.value })}
            placeholder="Value (empty matches any)"
            aria-label="Match value"
          />
        </div>
      )
    }

    const placeholder =
      mode === 'cwd' ? '/path/to/project'
        : mode === 'name' ? 'Pane name'
          : 'Value (empty matches any)'
    return (
      <Input
        value={rule.match_value}
        onChange={e => onChange({ match_value: e.target.value })}
        placeholder={placeholder}
        aria-label="Match value"
        className={mode === 'cwd' ? 'font-mono' : undefined}
      />
    )
  })()

  return (
    <div className="space-y-2 rounded-lg bg-card p-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex size-5 items-center justify-center rounded-md bg-muted text-[10px] font-medium tabular-nums text-muted-foreground">
            {index + 1}
          </span>
          <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            Rule {index + 1}
          </span>
        </div>
        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onMove(-1)}
            disabled={index === 0}
            aria-label="Move rule up"
            title="Higher priority"
          >
            <Icon icon={ArrowUp01Icon} size="md" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onMove(1)}
            disabled={index === total - 1}
            aria-label="Move rule down"
            title="Lower priority"
          >
            <Icon icon={ArrowDown01Icon} size="md" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={onRemove}
            aria-label="Remove rule"
            title="Remove rule"
            className="text-muted-foreground hover:text-destructive"
          >
            <Icon icon={Delete02Icon} size="md" />
          </Button>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <Field orientation="vertical" className="gap-1">
          <FieldLabel className="px-0 text-[10px] uppercase tracking-wider">Add-on</FieldLabel>
          <Select
            value={rule.addon_id || null}
            onValueChange={v => handleAddonChange(String(v ?? ''))}
          >
            <SelectTrigger className="w-full" aria-label="Add-on">
              <SelectValue placeholder="Select add-on" />
            </SelectTrigger>
            <SelectContent>
              {addonOptions.map(a => (
                <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field orientation="vertical" className="gap-1">
          <FieldLabel className="px-0 text-[10px] uppercase tracking-wider">Match on</FieldLabel>
          <Select value={mode} onValueChange={v => handleModeChange(String(v))}>
            <SelectTrigger className="w-full" aria-label="Match on">
              <SelectValue placeholder="Choose a field" />
            </SelectTrigger>
            <SelectContent>
              {fieldOptions.map(option => (
                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      {valueControl && (
        <Field orientation="vertical" className="gap-1">
          <FieldLabel className="px-0 text-[10px] uppercase tracking-wider">
            {mode === 'extra' ? 'Extra field path and value'
              : mode === 'custom' ? 'Match key and value'
                : mode === 'kind' ? 'Pane kind'
                  : mode === 'status' ? 'Pane status'
                    : mode === 'cwd' ? 'Working directory'
                      : 'Pane name'}
          </FieldLabel>
          {valueControl}
        </Field>
      )}

      <p className={cn('flex items-start gap-1.5 text-[11px] leading-snug', error ? 'text-destructive' : 'text-muted-foreground')}>
        {error && <Icon icon={AlertCircleIcon} size="sm" className="mt-px shrink-0" />}
        <span>{error ?? describeRule(rule, addon)}</span>
      </p>
    </div>
  )
}

function CollectionRow({
  collection,
  expanded = false,
  onToggle,
  onToggleEnabled,
  actions,
  nameArea,
  children,
}: {
  collection: Collection
  expanded?: boolean
  onToggle?: () => void
  onToggleEnabled: () => void
  actions?: React.ReactNode
  nameArea?: React.ReactNode
  children?: React.ReactNode
}) {
  const summary = (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="text-sm font-medium truncate">{collection.name}</span>
      <span className="text-xs text-muted-foreground font-mono truncate opacity-60">
        {collection.id}
        {collection.managed_by === 'user' && ' · User managed'}
      </span>
    </div>
  )

  const toggleIcon = (
    <span className="flex size-4 shrink-0 items-center justify-center self-center">
      <Icon
        icon={ChevronRightIcon}
        className={cn('size-4 text-muted-foreground transition-transform duration-200', expanded && 'rotate-90')}
      />
    </span>
  )

  return (
    <div>
      <div className="flex items-center gap-2 px-2 py-2">
        {onToggle ? (
          nameArea ? (
            <>
              {toggleIcon}
              {nameArea}
            </>
          ) : (
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={expanded}
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
            >
              {toggleIcon}
              {summary}
            </button>
          )
        ) : (
          <>
            <span className="size-4 shrink-0" />
            {summary}
          </>
        )}
        <span className="shrink-0 flex justify-center">{actions}</span>
        <span className="w-4 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
          {collection.rule_count > 0 ? collection.rule_count : ''}
        </span>
        <span className="w-12 shrink-0 flex justify-center">
          <Switch checked={collection.enabled} onCheckedChange={onToggleEnabled} />
        </span>
      </div>
      {children}
    </div>
  )
}
