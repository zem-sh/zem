import { useState, useEffect, useCallback } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import { Cancel01Icon, ChevronRightIcon, LockIcon, MoreHorizontalIcon, PlusIcon, SaveIcon } from '@hugeicons/core-free-icons'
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
    return <DialogSection title="COLLECTIONS" loading><div /></DialogSection>
  }

  const userCollections = collections.filter(c => c.managed_by === 'user')
  const addonCollections = collections.filter(c => c.managed_by === 'addon')

  return (
    <DialogSection
      className="mb-2"
      title="COLLECTIONS"
      description="Collections group panes and auto-assign them with rules."
      actions={
        <Popover open={createOpen} onOpenChange={setCreateOpen}>
          <PopoverTrigger render={<Button variant="ghost" />}>
            <HugeiconsIcon icon={PlusIcon} className="size-3.5" /> Add Collection
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 p-0 gap-0">
            <PopoverArrow />
            <PopoverHeader className="flex-row items-center justify-between border-b border-border p-2.5">
              <PopoverTitle>New Collection</PopoverTitle>
            </PopoverHeader>
            <div className="p-2">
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
          <div className="flex items-center px-2 py-1 text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
            <span className="flex-1">Name</span>
            <span className="w-14 text-right">Rules</span>
            <span className="w-12 text-center">On</span>
            <span className="w-10" />
          </div>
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

      {addonCollections.length > 0 && (
        <div>
          <div className="flex items-center gap-1.5 px-2 pt-2 pb-1">
            <Icon icon={LockIcon} size="sm" className="text-muted-foreground" />
            <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
              Add-on managed
            </span>
          </div>
          {addonCollections.map((c, i) => (
            <div key={c.id}>
              {i > 0 && <DialogSeparator />}
              <div className="flex items-center gap-2 px-2 py-2">
                <div className="flex flex-1 min-w-0 items-center gap-1.5">
                  <Icon icon={LockIcon} size="sm" className="text-muted-foreground shrink-0" />
                  <span className="text-xs font-medium truncate">{c.name}</span>
                  <span className="text-[10px] text-muted-foreground font-mono truncate opacity-60">{c.id}</span>
                </div>
                <span className="w-14 shrink-0 text-right text-xs text-muted-foreground">
                  {c.rule_count > 0 ? c.rule_count : '—'}
                </span>
                <span className="w-12 shrink-0 flex justify-center">
                  <Switch checked={c.enabled} onCheckedChange={() => handleToggleEnabled(c)} />
                </span>
                <span className="w-10 shrink-0" />
              </div>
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
  const [rules, setRules] = useState<CollectionRule[] | null>(null)
  const [rulesLoading, setRulesLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (expanded && rules === null && !rulesLoading) {
      setRulesLoading(true)
      collectionApi.getRules(collection.id)
        .then(setRules)
        .catch(() => showToast({ title: 'Failed to load rules', status: 'error' }))
        .finally(() => setRulesLoading(false))
    }
  }, [expanded, rules, rulesLoading, collection.id, showToast])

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

  const handleSaveRules = async () => {
    if (!rules) return
    setSaving(true)
    try {
      await collectionApi.updateRules(collection.id, rules)
      await onChanged()
      showToast({ title: 'Rules saved', status: 'success' })
    } catch {
      showToast({ title: 'Failed to save rules', status: 'error' })
    } finally {
      setSaving(false)
    }
  }

  const addRule = () => {
    setRules(prev => [...(prev ?? []), {
      addon_id: addons[0]?.id ?? '',
      match_key: '',
      match_value: '',
    }])
  }

  const updateRule = (idx: number, patch: Partial<CollectionRule>) => {
    setRules(prev => (prev ?? []).map((r, i) => i === idx ? { ...r, ...patch } : r))
  }

  const removeRule = (idx: number) => {
    setRules(prev => (prev ?? []).filter((_, i) => i !== idx))
  }

  return (
    <div>
      <div className="flex items-center gap-2 px-2 py-2">
        <div className="flex flex-1 min-w-0 items-center gap-1">
          <button
            onClick={onToggle}
            className="flex min-w-0 items-center gap-1 text-muted-foreground hover:text-foreground transition-colors"
          >
            <HugeiconsIcon icon={ChevronRightIcon} className={cn('size-3.5 shrink-0 transition-transform duration-200', expanded && 'rotate-90')} />
            {!renaming && <span className="text-xs font-medium truncate">{collection.name}</span>}
          </button>
          {renaming && (
            <>
              <Input
                value={nameDraft}
                onChange={e => setNameDraft(e.target.value)}
                className="h-7 w-40"
                autoFocus
                onKeyDown={e => {
                  if (e.key === 'Enter') commitRename()
                  if (e.key === 'Escape') { setRenaming(false); setNameDraft(collection.name) }
                }}
              />
              <Button variant="ghost" size="icon" onClick={commitRename} title="Save name">
                <HugeiconsIcon icon={SaveIcon} className="size-3.5" />
              </Button>
              <Button variant="ghost" size="icon" onClick={() => { setRenaming(false); setNameDraft(collection.name) }} title="Cancel">
                <HugeiconsIcon icon={Cancel01Icon} className="size-3.5" />
              </Button>
            </>
          )}
        </div>
        <span className="w-14 shrink-0 text-right text-xs text-muted-foreground">
          {collection.rule_count > 0 ? collection.rule_count : '—'}
        </span>
        <span className="w-12 shrink-0 flex justify-center">
          <Switch checked={collection.enabled} onCheckedChange={onToggleEnabled} />
        </span>
        <span className="w-10 shrink-0 flex justify-end">
          <DropdownMenu>
            <DropdownMenuTrigger>
              <Button variant="ghost" size="icon">
                <HugeiconsIcon icon={MoreHorizontalIcon} className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setRenaming(true)}>Rename</DropdownMenuItem>
              <DropdownMenuItem onClick={onDelete} className="text-destructive">Delete</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </div>

      {expanded && (
        <div className="space-y-2 border-t border-border/60 bg-secondary/40 px-2 py-2">
          {rulesLoading && (
            <div className="flex items-center justify-center py-4">
              <LoadingIndicator size="sm" />
            </div>
          )}
          {!rulesLoading && rules && (
            <>
              <div className="space-y-2">
                {rules.length === 0 && (
                  <span className="text-[10px] text-muted-foreground italic block py-1">
                    No rules — panes only land here when added by a rule.
                  </span>
                )}
                {rules.map((rule, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <Select
                      value={rule.addon_id}
                      onValueChange={v => updateRule(idx, { addon_id: String(v) })}
                    >
                      <SelectTrigger className="w-36 shrink-0">
                        <SelectValue placeholder="Add-on" />
                      </SelectTrigger>
                      <SelectContent>
                        {addons.map(a => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      value={rule.match_key}
                      onChange={e => updateRule(idx, { match_key: e.target.value })}
                      placeholder="extra.explorer.connection | cwd | name | kind | status"
                      className="flex-1 min-w-0 font-mono"
                    />
                    <Input
                      value={rule.match_value}
                      onChange={e => updateRule(idx, { match_value: e.target.value })}
                      placeholder="Value (empty = any)"
                      className="w-40 shrink-0"
                    />
                    <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive shrink-0" onClick={() => removeRule(idx)}>
                      <HugeiconsIcon icon={Cancel01Icon} className="size-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between pt-1">
                <Button variant="ghost" onClick={addRule}>
                  <HugeiconsIcon icon={PlusIcon} className="size-4 mr-1" /> Add rule
                </Button>
                <Button onClick={handleSaveRules} disabled={saving}>
                  {saving ? <LoadingIndicator size="sm" className="mr-1" /> : <HugeiconsIcon icon={SaveIcon} className="size-4 mr-1" />}
                  Save rules
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
