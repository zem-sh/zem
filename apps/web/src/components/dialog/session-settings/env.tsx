import { useState, type FormEvent } from 'react'
import { Icon } from '@zem-sh/pane'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { HugeiconsIcon } from '@hugeicons/react'
import { EyeIcon, EyeOffIcon, KeyRoundIcon, MoreHorizontalIcon, PlusIcon } from '@hugeicons/core-free-icons'
import { timeAgo } from '@/lib/api'
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from '@/components/ui/combobox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldLabel } from '@/components/ui/field'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { DialogSection } from '../shared'

interface EnvVar {
  key: string
  value: string
  environment: string
  created_at: string
  updated_at: string
}

interface EnvVarsTabProps {
  vars: EnvVar[]
  loading: boolean
  onAdd: (key: string, value: string, environments: string[]) => void | Promise<void>
  onUpdate: (idx: number, v: EnvVar) => void
  onRemove: (idx: number) => void
  onSave: (idx: number, v: EnvVar) => void | Promise<void>
  environment?: string
  environments?: string[]
}

export function EnvVarsTab({ vars, loading, onAdd, onUpdate, onRemove, onSave, environment = 'development', environments = [] }: EnvVarsTabProps) {
  const defaultEnvironment = environments.includes(environment) ? environment : environments[0] ?? environment
  const [showForm, setShowForm] = useState(false)
  const [editingIdx, setEditingIdx] = useState<number | null>(null)
  const [key, setKey] = useState('')
  const [value, setValue] = useState('')
  const [formEnvironment, setFormEnvironment] = useState(defaultEnvironment)
  const [formEnvironments, setFormEnvironments] = useState<Set<string>>(() => new Set([defaultEnvironment]))
  const [secret, setSecret] = useState(true)
  const [saving, setSaving] = useState(false)
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set())
  const [environmentFilter, setEnvironmentFilter] = useState('all')
  const environmentAnchor = useComboboxAnchor()
  const visibleVars = environmentFilter === 'all' ? vars : vars.filter(variable => variable.environment === environmentFilter)

  const closeForm = () => {
    setShowForm(false)
    setEditingIdx(null)
    setKey('')
    setValue('')
    setFormEnvironment(defaultEnvironment)
    setFormEnvironments(new Set([defaultEnvironment]))
  }

  const openAdd = () => {
    setEditingIdx(null)
    setKey('')
    setValue('')
    setFormEnvironment(defaultEnvironment)
    setFormEnvironments(new Set([defaultEnvironment]))
    setShowForm(true)
  }

  const openEdit = (idx: number, variable: EnvVar) => {
    setEditingIdx(idx)
    setKey(variable.key)
    setValue(variable.value)
    setFormEnvironment(variable.environment)
    setShowForm(true)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const cleanKey = key.trim()
    if (!cleanKey || saving || (editingIdx === null && formEnvironments.size === 0)) return
    setSaving(true)
    try {
      if (editingIdx === null) {
        await onAdd(cleanKey, value, [...formEnvironments])
      } else {
        const original = vars[editingIdx]
        const updated = { ...original, key: cleanKey, value, environment: formEnvironment }
        onUpdate(editingIdx, updated)
        await onSave(editingIdx, updated)
      }
      closeForm()
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <DialogSection
        title="ENVIRONMENT VARIABLES"
        description="Values available to this session."
        loading={loading}
        actions={<>
          <Select value={environmentFilter} onValueChange={value => setEnvironmentFilter(String(value ?? 'all'))}>
            <SelectTrigger size="sm" style={{ height: 28, minHeight: 28 }} className="w-36 rounded-md border border-border bg-background py-0 pl-3 pr-1.5 text-xs/relaxed"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All environments</SelectItem>
              {environments.map(name => <SelectItem key={name} value={name}>{name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button onClick={openAdd} variant="outline">Add Variable</Button>
        </>}
      >
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="grid grid-cols-[minmax(150px,1fr)_minmax(120px,1.2fr)_120px_36px] gap-3 border-b border-border bg-muted/40 px-4 py-2.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          <span>Name</span><span>Value</span><span>Environment</span><span />
        </div>
        {visibleVars.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
            <Icon icon={KeyRoundIcon} size="2xl" className="text-muted-foreground" />
            <p className="text-sm font-medium">No variables yet</p>
            <p className="text-xs text-muted-foreground">Add a variable to make it available to this session.</p>
            <Button variant="outline" size="sm" onClick={openAdd} className="mt-2 gap-1.5"><HugeiconsIcon icon={PlusIcon} /> Add Variable</Button>
          </div>
        ) : visibleVars.map(variable => {
          const idx = vars.indexOf(variable)
          return (
          <div key={`${variable.environment}:${variable.key}`} className="grid grid-cols-[minmax(150px,1fr)_minmax(120px,1.2fr)_120px_36px] items-center gap-3 border-b border-border last:border-0 px-4 py-3">
            <span className="truncate font-mono text-xs">{variable.key}</span>
            <span className="flex min-w-0 items-center gap-1.5 font-mono text-xs text-muted-foreground">
              <span className="truncate">{!variable.value ? <span className="italic">Empty</span> : revealed.has(`${variable.environment}:${variable.key}`) ? variable.value : '••••••••••••'}</span>
              {variable.value && <button type="button" aria-label={revealed.has(`${variable.environment}:${variable.key}`) ? 'Hide value' : 'Show value'} onClick={() => setRevealed(current => { const next = new Set(current); const id = `${variable.environment}:${variable.key}`; next.has(id) ? next.delete(id) : next.add(id); return next })} className="shrink-0 text-muted-foreground hover:text-foreground">{revealed.has(`${variable.environment}:${variable.key}`) ? <HugeiconsIcon icon={EyeOffIcon} className="size-3.5" /> : <HugeiconsIcon icon={EyeIcon} className="size-3.5" />}</button>}
            </span>
            <span className="truncate text-xs text-muted-foreground">{variable.environment}</span>
            <DropdownMenu>
              <DropdownMenuTrigger><Button variant="ghost" size="icon-xs" aria-label={`Actions for ${variable.key}`}><HugeiconsIcon icon={MoreHorizontalIcon} /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => openEdit(idx, variable)}>Edit</DropdownMenuItem>
                <DropdownMenuItem onClick={() => onRemove(idx)} className="text-destructive">Delete</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          )
        })}
      </div>
      {!loading && visibleVars.length > 0 && <p className="text-[10px] text-muted-foreground">{visibleVars.length} {visibleVars.length === 1 ? 'variable' : 'variables'} · updated {timeAgo(visibleVars.reduce((latest, item) => item.updated_at > latest ? item.updated_at : latest, visibleVars[0].updated_at))}</p>}
      </DialogSection>
      <Dialog open={showForm} onOpenChange={open => { if (!open) closeForm() }}>
        <DialogContent showCloseButton={false} className="sm:max-w-sm">
          <DialogTitle>{editingIdx === null ? 'Add Environment Variable' : 'Edit Environment Variable'}</DialogTitle>
          <form onSubmit={submit} className="space-y-3">
            <Field><FieldLabel>Name</FieldLabel><Input autoFocus value={key} onChange={event => setKey(event.target.value)} placeholder="e.g. DATABASE_URL" className="font-mono" /></Field>
            <Field>
              <FieldLabel>Value</FieldLabel>
              <div className="relative"><Input type={secret ? 'password' : 'text'} value={value} onChange={event => setValue(event.target.value)} placeholder="Enter a value" className="pr-9 font-mono" /><button type="button" aria-label={secret ? 'Show value' : 'Hide value'} onClick={() => setSecret(!secret)} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">{secret ? <HugeiconsIcon icon={EyeIcon} className="size-4" /> : <HugeiconsIcon icon={EyeOffIcon} className="size-4" />}</button></div>
            </Field>
            {editingIdx === null ? (
              <Field>
                <FieldLabel>Environments</FieldLabel>
                <Combobox
                  multiple
                  autoHighlight
                  items={environments}
                  value={[...formEnvironments]}
                  onValueChange={values => setFormEnvironments(new Set(values as string[]))}
                >
                  <ComboboxChips ref={environmentAnchor} style={{ minHeight: 32, maxHeight: 96 }} className="w-full min-w-0 flex-wrap overflow-y-auto rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none focus-within:border-ring focus-within:ring-1 focus-within:ring-ring/50 md:text-sm dark:bg-input/30">
                    <ComboboxValue>
                      {(values) => <>
                        {values.map((selected: string) => <ComboboxChip key={selected} className="h-auto max-w-full truncate py-0.5">{selected}</ComboboxChip>)}
                        <ComboboxChipsInput placeholder="Select environments" className="h-7 min-w-16 text-sm" />
                      </>}
                    </ComboboxValue>
                  </ComboboxChips>
                  <ComboboxContent anchor={environmentAnchor}>
                    <ComboboxEmpty>No environments found.</ComboboxEmpty>
                    <ComboboxList>
                      {item => <ComboboxItem key={item} value={item}>{item}</ComboboxItem>}
                    </ComboboxList>
                  </ComboboxContent>
                </Combobox>
              </Field>
            ) : (
              <Field><FieldLabel>Environment</FieldLabel><Select value={formEnvironment} onValueChange={selected => setFormEnvironment(String(selected ?? ''))}><SelectTrigger style={{ height: 32, minHeight: 32 }} className="w-full rounded-lg border border-input bg-background px-2.5 py-0 text-sm"><SelectValue /></SelectTrigger><SelectContent>{environments.map(name => <SelectItem key={name} value={name}>{name}</SelectItem>)}</SelectContent></Select></Field>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" className="flex-1" onClick={closeForm}>Cancel</Button>
              <Button type="submit" className="flex-1" disabled={!key.trim() || saving || (editingIdx === null && formEnvironments.size === 0)}>{saving ? 'Saving…' : 'Save'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
