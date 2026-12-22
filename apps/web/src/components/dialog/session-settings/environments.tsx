import { useState, type FormEvent } from 'react'
import { CheckIcon, MoreHorizontalIcon, PlusIcon } from '@hugeicons/core-free-icons'
import { timeAgo, type Environment } from '@/lib/api'
import { DialogSection } from '../shared'
import {
  Icon,
  Button,
  Input,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
  Field,
  FieldLabel,
} from '@zem-sh/ui'

interface EnvironmentsTabProps {
  environments: Environment[]
  activeEnvironmentId: number | null
  loading: boolean
  onAdd: (name: string) => void
  onDelete: (id: number) => void
  onSetActive: (id: number) => void
}

export function EnvironmentsTab({ environments, activeEnvironmentId, loading, onAdd, onDelete, onSetActive }: EnvironmentsTabProps) {
  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState('')

  const closeForm = () => {
    setShowForm(false)
    setName('')
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const cleanName = name.trim()
    if (!cleanName) return
    onAdd(cleanName)
    closeForm()
  }

  return (
    <>
      <DialogSection
        title="ENVIRONMENTS"
        itemId="session-environments"
        firstSection
        description="Manage where your session variables are available."
        loading={loading}
        actions={<Button onClick={() => setShowForm(true)} variant="outline">Add Environment</Button>}
      >
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="grid grid-cols-[minmax(140px,1fr)_100px_120px_36px] gap-3 border-b border-border bg-muted/40 px-4 py-2.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          <span>Name</span><span>Status</span><span>Updated</span><span />
        </div>
        {environments.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <p className="text-sm font-medium">No environments yet</p>
            <p className="text-xs text-muted-foreground">Create an environment to organize session variables.</p>
            <Button variant="outline" size="sm" onClick={() => setShowForm(true)} className="mt-1 gap-1.5"><Icon icon={PlusIcon} /> Add Environment</Button>
          </div>
        ) : environments.map(env => {
          const active = env.id === activeEnvironmentId
          return <div key={env.id} data-dialog-item={`session-environment:${env.name}`} className="grid grid-cols-[minmax(140px,1fr)_100px_120px_36px] items-center gap-3 border-b border-border last:border-0 px-4 py-3">
            <span className="truncate font-mono text-xs">{env.name}</span>
            <span className={`flex items-center gap-1.5 text-xs ${active ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}`}>{active && <Icon
                                                                                                                                                              icon={CheckIcon}
                                                                                                                                                              size="md"
                                                                                                                                                            />}{active ? 'Active' : '—'}</span>
            <span className="text-[11px] text-muted-foreground">{timeAgo(env.updated_at)}</span>
            <DropdownMenu>
              <DropdownMenuTrigger><Button variant="ghost" size="icon-xs" aria-label={`Actions for ${env.name}`}><Icon icon={MoreHorizontalIcon} /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {!active && <DropdownMenuItem onClick={() => onSetActive(env.id)}>Set as Active</DropdownMenuItem>}
                <DropdownMenuItem onClick={() => onDelete(env.id)} className="text-destructive">Delete</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        })}
      </div>
      </DialogSection>
      <Dialog open={showForm} onOpenChange={open => { if (!open) closeForm() }}>
        <DialogContent showCloseButton={false} className="sm:max-w-sm">
          <DialogTitle>Create Environment</DialogTitle>
          <form onSubmit={submit} className="space-y-3">
            <Field><FieldLabel>Name</FieldLabel><Input autoFocus value={name} onChange={event => setName(event.target.value)} placeholder="e.g. staging" className="font-mono" /></Field>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={closeForm}>Cancel</Button>
              <Button type="submit" className="w-32" disabled={!name.trim()}>Create</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
