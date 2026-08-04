import { useState, useEffect, useCallback } from 'react'
import { Plus, Trash2, Pencil, Lock, Save, X, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { collectionApi, addonApi, type Collection, type CollectionRule, type AddonMeta } from '@/lib/api'
import { SettingsSection } from '../settings/shared'
import { LoadingIndicator } from '@/components/loading-indicator'
import { useToast } from '@/components/toast-provider'
import { useCollectionStore } from '@/store/collection-store'
import { useWorkspaces } from '@/lib/queries'
import { Accordion } from '@/components/accordion'
import { cn } from '@/lib/utils'

interface CollectionsPanelProps {
  addons: AddonMeta[]
}

export function CollectionsPanel({ addons }: CollectionsPanelProps) {
  const { showToast } = useToast()
  const [collections, setCollections] = useState<Collection[]>([])
  const [loading, setLoading] = useState(true)
  const [newName, setNewName] = useState('')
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
    return <SettingsSection title="COLLECTIONS" loading><div /></SettingsSection>
  }

  const userCollections = collections.filter(c => c.managed_by === 'user')
  const addonCollections = collections.filter(c => c.managed_by === 'addon')

  return (
    <SettingsSection
      title="COLLECTIONS"
      description="Create collections and auto-assign add-on panes to them with rules."
      actions={
        <div className="flex items-center gap-2">
          <Input
            value={newName}
            onChange={e => setNewName(e.target.value)}
            placeholder="New collection name"
            className="h-7 w-40 text-xs"
            onKeyDown={e => { if (e.key === 'Enter') handleCreate() }}
          />
          <Button size="sm" className="h-7 text-xs" onClick={handleCreate} disabled={!newName.trim() || creating}>
            {creating ? <LoadingIndicator size="sm" className="mr-1" /> : <Plus className="size-3 mr-1" />}
            Create
          </Button>
        </div>
      }
    >
      <div className="space-y-1">
        {userCollections.length === 0 && (
          <span className="text-[10px] text-muted-foreground italic py-2 block">No user collections yet — create one to start adding rules.</span>
        )}
        {userCollections.map(c => (
          <UserCollectionCard
            key={c.id}
            collection={c}
            addons={addons}
            expanded={expanded.has(c.id)}
            onToggle={() => toggleExpanded(c.id)}
            onToggleEnabled={() => handleToggleEnabled(c)}
            onDelete={() => handleDelete(c)}
            onChanged={async () => { await load(); notifyChanged() }}
          />
        ))}

        {addonCollections.length > 0 && (
          <>
            <div className="flex items-center gap-1.5 pt-3 pb-1">
              <Lock className="size-3 text-muted-foreground/60" />
              <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                Add-on managed
              </span>
            </div>
            {addonCollections.map(c => (
              <div key={c.id} className="flex items-center justify-between py-1.5 px-2 rounded-md bg-muted/30">
                <div className="flex items-center gap-2 min-w-0">
                  <Lock className="size-3 text-muted-foreground/40 shrink-0" />
                  <span className="text-sm truncate">{c.name}</span>
                  <span className="text-[10px] text-muted-foreground/60 truncate">{c.id}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {c.rule_count > 0 && (
                    <span className="text-[10px] text-muted-foreground/60">{c.rule_count} rule{c.rule_count === 1 ? '' : 's'}</span>
                  )}
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      className="sr-only peer"
                      checked={c.enabled}
                      onChange={() => handleToggleEnabled(c)}
                    />
                    <div className="w-8 h-4 bg-muted rounded-full peer peer-checked:bg-primary after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-background after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:after:translate-x-full" />
                  </label>
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </SettingsSection>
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
  const { data: workspaces = [] } = useWorkspaces()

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
      workspace_id: null,
    }])
  }

  const updateRule = (idx: number, patch: Partial<CollectionRule>) => {
    setRules(prev => (prev ?? []).map((r, i) => i === idx ? { ...r, ...patch } : r))
  }

  const removeRule = (idx: number) => {
    setRules(prev => (prev ?? []).filter((_, i) => i !== idx))
  }

  return (
    <div className="rounded-xl border border-border overflow-hidden">
      <div className="flex items-center justify-between py-1.5 px-2 rounded-md hover:bg-accent/50 transition-colors">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={onToggle}
            className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors"
          >
            <ChevronRight className={cn('size-3.5 transition-transform duration-200', expanded && 'rotate-90')} />
            {renaming ? (
              <Input
                value={nameDraft}
                onChange={e => setNameDraft(e.target.value)}
                className="h-6 w-36 text-xs"
                autoFocus
                onKeyDown={e => {
                  if (e.key === 'Enter') commitRename()
                  if (e.key === 'Escape') { setRenaming(false); setNameDraft(collection.name) }
                }}
                onClick={e => e.stopPropagation()}
              />
            ) : (
              <span className="text-sm truncate">{collection.name}</span>
            )}
          </button>
          {collection.rule_count > 0 && (
            <span className="text-[10px] text-muted-foreground/60">{collection.rule_count} rule{collection.rule_count === 1 ? '' : 's'}</span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {renaming ? (
            <>
              <Button variant="ghost" size="icon-xs" onClick={commitRename} title="Save name">
                <Save className="size-3" />
              </Button>
              <Button variant="ghost" size="icon-xs" onClick={() => { setRenaming(false); setNameDraft(collection.name) }} title="Cancel">
                <X className="size-3" />
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" size="icon-xs" onClick={() => setRenaming(true)} title="Rename">
                <Pencil className="size-3" />
              </Button>
              <Button variant="ghost" size="icon-xs" className="text-destructive" onClick={onDelete} title="Delete">
                <Trash2 className="size-3" />
              </Button>
            </>
          )}
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              className="sr-only peer"
              checked={collection.enabled}
              onChange={onToggleEnabled}
            />
            <div className="w-8 h-4 bg-muted rounded-full peer peer-checked:bg-primary after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-background after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:after:translate-x-full" />
          </label>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-border/60 bg-secondary/40 p-2 space-y-2">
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
                  <div key={idx} className="flex items-center gap-2">
                    <Select
                      value={rule.addon_id}
                      onValueChange={v => updateRule(idx, { addon_id: String(v) })}
                    >
                      <SelectTrigger className="h-7 w-36 text-xs shrink-0">
                        <SelectValue placeholder="Add-on" />
                      </SelectTrigger>
                      <SelectContent>
                        {addons.map(a => (
                          <SelectItem key={a.id} value={a.id} className="text-xs">
                            {a.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select
                      value={rule.workspace_id != null ? String(rule.workspace_id) : '__all__'}
                      onValueChange={v => updateRule(idx, { workspace_id: v === '__all__' ? null : Number(v) })}
                    >
                      <SelectTrigger className="h-7 w-32 text-xs shrink-0" title="Scope">
                        <SelectValue placeholder="All workspaces" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__all__" className="text-xs">All workspaces</SelectItem>
                        {(workspaces as any[]).map((w: any) => (
                          <SelectItem key={w.id} value={String(w.id)} className="text-xs">
                            {w.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      value={rule.match_key}
                      onChange={e => updateRule(idx, { match_key: e.target.value })}
                      placeholder="extra.explorer.connection | cwd | name | kind | status"
                      className="h-7 flex-1 min-w-0 text-xs font-mono"
                    />
                    <Input
                      value={rule.match_value}
                      onChange={e => updateRule(idx, { match_value: e.target.value })}
                      placeholder="Value (empty = any)"
                      className="h-7 w-32 shrink-0 text-xs"
                    />
                    <Button variant="ghost" size="icon-xs" className="text-muted-foreground hover:text-destructive shrink-0" onClick={() => removeRule(idx)}>
                      <X className="size-3" />
                    </Button>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between pt-1">
                <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={addRule}>
                  <Plus className="size-3 mr-1" /> Add rule
                </Button>
                <Button size="sm" className="h-7 text-xs" onClick={handleSaveRules} disabled={saving}>
                  {saving ? <LoadingIndicator size="sm" className="mr-1" /> : <Save className="size-3 mr-1" />}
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
