import { useEffect, useState, type FormEvent } from 'react'
import { Icon } from '@zem-sh/pane'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldLabel } from '@/components/ui/field'
import { HugeiconsIcon } from '@hugeicons/react'
import { CalendarDaysIcon, Loading01Icon, MoreHorizontalIcon, PencilIcon, PlayIcon, PlusIcon, TerminalIcon } from '@hugeicons/core-free-icons'
import { DialogSection } from '../shared'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { TaskSchedule } from '@/lib/api/types'
import { CodeEditor } from '@/components/ui/code-editor'
import { format } from 'date-fns'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

export interface TaskDef {
  name: string
  script: string
  description: string
  depends: string[]
  schedule: TaskSchedule
}

interface TasksTabProps {
  tasks: TaskDef[]
  loading: boolean
  onAdd: (task: TaskDef) => void | Promise<void>
  onRemove: (idx: number) => void
  onSave: (idx: number, task: TaskDef) => void | Promise<void>
  onRun: (name: string) => void | Promise<void>
}

export const emptyTask: TaskDef = { name: '', script: '', description: '', depends: [], schedule: { type: 'manual' } }

function DateTimePicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false)
  const date = new Date(value)
  const time = format(date, 'HH:mm')

  const setDateTime = (day: Date, timeValue = time) => {
    const [hours, minutes] = timeValue.split(':').map(Number)
    const next = new Date(day)
    next.setHours(hours, minutes, 0, 0)
    onChange(next.toISOString())
  }

  return (
    <div className="flex min-w-0 gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger render={<Button type="button" variant="outline" className="h-7 min-w-0 flex-1 justify-start gap-2 px-2 text-xs font-normal" />}>
          <HugeiconsIcon icon={CalendarDaysIcon} className="size-3.5 text-muted-foreground" />
          {format(date, 'PPP')}
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-0">
          <Calendar mode="single" selected={date} onSelect={day => { if (day) { setDateTime(day); setOpen(false) } }} />
        </PopoverContent>
      </Popover>
      <Input type="time" className="h-7 w-24 shrink-0 px-2 text-xs" value={time} onChange={event => setDateTime(date, event.target.value)} />
    </div>
  )
}

function scheduleLabel(schedule: TaskSchedule) {
  if (schedule.type === 'manual') return 'Manual'
  if (schedule.type === 'once') return `Once · ${new Date(schedule.run_at).toLocaleString()}`
  return `Every ${schedule.every_seconds >= 86400 ? `${schedule.every_seconds / 86400}d` : schedule.every_seconds >= 3600 ? `${schedule.every_seconds / 3600}h` : `${schedule.every_seconds / 60}m`}`
}

export function TasksTab({ tasks, loading, onAdd, onRemove, onSave, onRun }: TasksTabProps) {
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingIdx, setEditingIdx] = useState<number | null>(null)
  const [runningTask, setRunningTask] = useState<string | null>(null)
  const [runError, setRunError] = useState<string | null>(null)

  const openAdd = () => {
    setEditingIdx(null)
    setEditorOpen(true)
  }

  const openEdit = (idx: number) => {
    setEditingIdx(idx)
    setEditorOpen(true)
  }

  const runTask = async (name: string) => {
    if (runningTask) return
    setRunningTask(name)
    setRunError(null)
    try {
      await onRun(name)
    } catch (error) {
      setRunError(`${name}: ${error instanceof Error ? error.message : 'Could not run task.'}`)
    } finally {
      setRunningTask(null)
    }
  }

  return (
    <>
      <DialogSection
        title="TASKS"
        description="Bash scripts you can run for this session."
        loading={loading}
        actions={<Button onClick={openAdd} variant="outline">Add Task</Button>}
      >
        <div className="overflow-hidden rounded-lg border border-border bg-card">
          <div className="grid grid-cols-[minmax(100px,0.7fr)_minmax(150px,1.3fr)_minmax(100px,0.7fr)_minmax(100px,0.8fr)_76px] gap-3 border-b border-border bg-muted/40 px-4 py-2.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            <span>Name</span><span>Script</span><span>Depends on</span><span>Schedule</span><span />
          </div>
          {tasks.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
              <p className="text-sm font-medium">No tasks yet</p>
              <p className="text-xs text-muted-foreground">Add a Bash script you can run for this session.</p>
              <Button variant="outline" size="sm" onClick={openAdd} className="mt-1 gap-1.5"><HugeiconsIcon icon={PlusIcon} /> Add Task</Button>
            </div>
          ) : tasks.map((item, idx) => (
            <div key={`${item.name}-${idx}`} className="grid grid-cols-[minmax(100px,0.7fr)_minmax(150px,1.3fr)_minmax(100px,0.7fr)_minmax(100px,0.8fr)_76px] items-center gap-3 border-b border-border last:border-0 px-4 py-3">
              <span className="truncate font-mono text-xs">{item.name || 'Unnamed task'}</span>
              <span className="truncate font-mono text-xs text-muted-foreground" title={item.script}>{item.script.split('\n')[0]}</span>
              <span className="truncate text-xs text-muted-foreground" title={item.depends.join(', ')}>{item.depends.length ? item.depends.join(', ') : '—'}</span>
              <span className="truncate text-xs text-muted-foreground" title={scheduleLabel(item.schedule)}>{scheduleLabel(item.schedule)}</span>
              <div className="flex items-center justify-end gap-0.5">
                <Button variant="ghost" size="icon-xs" aria-label={`Edit ${item.name}`} title="Edit task" onClick={() => openEdit(idx)}><HugeiconsIcon icon={PencilIcon} /></Button>
                <Button variant="ghost" size="icon-xs" aria-label={`Run ${item.name}`} title="Run task" disabled={runningTask !== null} onClick={() => void runTask(item.name)}>
                  {runningTask === item.name ? <HugeiconsIcon icon={Loading01Icon} className="animate-spin" /> : <HugeiconsIcon icon={PlayIcon} />}
                </Button>
                <DropdownMenu>
                <DropdownMenuTrigger><Button variant="ghost" size="icon-xs" aria-label={`More actions for ${item.name}`}><HugeiconsIcon icon={MoreHorizontalIcon} /></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => onRemove(idx)} className="text-destructive">Delete</DropdownMenuItem>
                </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          ))}
        </div>
        {runError && <p role="alert" className="mt-2 text-xs text-destructive">{runError}</p>}
      </DialogSection>

      <TaskEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        initialTask={editingIdx === null ? emptyTask : tasks[editingIdx] ?? emptyTask}
        onSave={async task => {
          if (editingIdx === null) await onAdd(task)
          else await onSave(editingIdx, task)
        }}
      />
    </>
  )
}

export function TaskEditorDialog({
  open,
  onOpenChange,
  initialTask,
  onSave,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialTask: TaskDef
  onSave: (task: TaskDef) => void | Promise<void>
}) {
  const [task, setTask] = useState<TaskDef>(initialTask)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setTask({ ...initialTask, depends: [...initialTask.depends] })
    setError(null)
  }, [open, initialTask])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const cleanTask: TaskDef = {
      name: task.name.trim(),
      script: task.script,
      description: task.description.trim(),
      depends: task.depends,
      schedule: task.schedule,
    }
    if (!cleanTask.name || !cleanTask.script.trim() || saving) return
    setSaving(true)
    try {
      await onSave(cleanTask)
      onOpenChange(false)
    } catch {
      setError('Could not save the task. Check the values and try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogTitle>{initialTask.name ? 'Edit Task' : 'Create Task'}</DialogTitle>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field><FieldLabel>Name</FieldLabel><Input autoFocus value={task.name} onChange={event => setTask(current => ({ ...current, name: event.target.value }))} placeholder="e.g. build" className="font-mono" /></Field>
            <Field><FieldLabel>Description (optional)</FieldLabel><Input value={task.description} onChange={event => setTask(current => ({ ...current, description: event.target.value }))} placeholder="What this task does" /></Field>
          </div>
          <Field>
            <div className="overflow-hidden rounded-md border border-border bg-[#282c34]">
              <div className="flex h-8 items-center justify-between border-b border-[#3b4048] bg-[#21252b] px-3 text-[10px] text-[#abb2bf]">
                <span className="flex items-center gap-1.5"><Icon icon={TerminalIcon} size="sm" /> Bash</span>
                <span className="font-mono">.sh</span>
              </div>
              <CodeEditor
                language="bash"
                value={task.script}
                onChange={script => setTask(current => ({ ...current, script }))}
                className="h-64 rounded-none border-0 [&_.cm-gutters]:border-[#3b4048] [&_.cm-gutters]:bg-[#21252b] [&_.cm-scroller]:overscroll-contain"
              />
            </div>
          </Field>
          <Field>
            <FieldLabel>Dependencies (optional)</FieldLabel>
            <Input value={task.depends.join(', ')} onChange={event => setTask(current => ({ ...current, depends: event.target.value.split(',').map(name => name.trim()).filter(Boolean) }))} placeholder="e.g. install, test" />
          </Field>
          <div className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-2">
            <Field>
              <FieldLabel>Schedule</FieldLabel>
              <Select value={task.schedule.type} onValueChange={value => {
                const runAt = new Date(Date.now() + 5 * 60_000).toISOString()
                setTask(current => ({ ...current, schedule: value === 'once' ? { type: 'once', run_at: runAt } : value === 'interval' ? { type: 'interval', every_seconds: 3600, next_run_at: runAt } : { type: 'manual' } }))
              }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="manual">Manual</SelectItem><SelectItem value="once">Run once</SelectItem><SelectItem value="interval">Repeat</SelectItem></SelectContent>
              </Select>
            </Field>
            {task.schedule.type === 'once' && <Field><FieldLabel>Run at</FieldLabel><DateTimePicker value={task.schedule.run_at} onChange={run_at => setTask(current => ({ ...current, schedule: { type: 'once', run_at } }))} /></Field>}
            {task.schedule.type === 'interval' && <>
              <Field><FieldLabel>Every (seconds)</FieldLabel><Input type="number" min={60} max={31536000} value={task.schedule.every_seconds} onChange={event => setTask(current => current.schedule.type === 'interval' ? ({ ...current, schedule: { ...current.schedule, every_seconds: Number(event.target.value) } }) : current)} /></Field>
              <Field><FieldLabel>Next run</FieldLabel><DateTimePicker value={task.schedule.next_run_at} onChange={next_run_at => setTask(current => current.schedule.type === 'interval' ? ({ ...current, schedule: { ...current.schedule, next_run_at } }) : current)} /></Field>
            </>}
          </div>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <DialogFooter className="sm:flex-row">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={!task.name.trim() || !task.script.trim() || saving}>{saving ? 'Saving…' : initialTask.name ? 'Save' : 'Create'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
