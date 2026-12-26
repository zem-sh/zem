import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CalendarDaysIcon, Loading01Icon, MoreHorizontalIcon, Edit03Icon, PlayIcon, PlusIcon, TerminalIcon, ZapIcon } from '@hugeicons/core-free-icons'
import { DialogSection } from '../shared'
import type {
  TaskExecutor,
  TaskOperationKind,
  TaskOperationScope,
  TaskSchedule,
} from '@/lib/api/types'
import { addonCache, type AddonOperationDef } from '@/store/addon-cache'
import { format } from 'date-fns'
import {
  Icon,
  Button,
  Input,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
  Field,
  FieldLabel,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  CodeEditor,
  Calendar,
  Popover,
  PopoverContent,
  PopoverTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Textarea,
} from '@zem-sh/ui'

export interface TaskDef {
  name: string
  script: string
  executor: TaskExecutor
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

const scriptExecutor: TaskExecutor = { type: 'script' }

function emptyAddonExecutor(): TaskExecutor {
  return {
    type: 'addon_operation',
    addon_id: '',
    operation: '',
    kind: 'query',
    scope: 'session',
    params: '{}',
  }
}

export const emptyTask: TaskDef = {
  name: '',
  script: '',
  executor: scriptExecutor,
  description: '',
  depends: [],
  schedule: { type: 'manual' },
}

export function taskExecutor(task: { executor?: TaskExecutor }): TaskExecutor {
  return task.executor?.type === 'addon_operation' ? task.executor : scriptExecutor
}

export function taskSummary(task: { script: string; executor?: TaskExecutor }): string {
  const executor = taskExecutor(task)
  if (executor.type === 'addon_operation') {
    return `${executor.addon_id || 'addon'}:${executor.operation || 'operation'} · ${executor.kind} · ${executor.scope}`
  }
  const lines = task.script.split('\n')
  return lines[0] || 'Bash script'
}

function operationKey(operation: AddonOperationDef): string {
  return `${operation.addonId}:${operation.scope}:${operation.kind}:${operation.name}`
}

function operationTitle(operation: AddonOperationDef): string {
  return (operation.title || operation.name).replace(/_/g, ' ')
}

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
        <PopoverTrigger render={<Button type="button" variant="outline" className="h-10 min-w-0 flex-1 justify-start gap-2 px-2.5 text-xs font-normal" />}>
          <Icon icon={CalendarDaysIcon} size="md" className="text-muted-foreground" />
          {format(date, 'PPP')}
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-0">
          <Calendar mode="single" selected={date} onSelect={day => { if (day) { setDateTime(day); setOpen(false) } }} />
        </PopoverContent>
      </Popover>
      <Input type="time" className="w-24 shrink-0 px-2 text-xs" value={time} onChange={event => setDateTime(date, event.target.value)} />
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
        itemId="session-tasks"
        firstSection
        description="Bash scripts and add-on operations you can run for this session."
        loading={loading}
        actions={<Button onClick={openAdd} variant="outline">Add Task</Button>}
      >
        <div className="overflow-hidden rounded-lg bg-muted">
          <div className="grid grid-cols-[minmax(100px,0.7fr)_minmax(150px,1.3fr)_minmax(100px,0.7fr)_minmax(100px,0.8fr)_76px] gap-3 border-b border-border/60 px-4 py-2.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            <span>Name</span><span>Command</span><span>Depends on</span><span>Schedule</span><span />
          </div>
          {tasks.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
              <p className="text-sm font-medium">No tasks yet</p>
              <p className="text-xs text-muted-foreground">Add a Bash script or an add-on operation you can run for this session.</p>
              <Button variant="outline" onClick={openAdd} className="mt-1 gap-1.5"><Icon icon={PlusIcon} /> Add Task</Button>
            </div>
          ) : tasks.map((item, idx) => {
            const summary = taskSummary(item)
            return (
              <div key={`${item.name}-${idx}`} data-dialog-item={`session-task:${item.name}`} className="grid grid-cols-[minmax(100px,0.7fr)_minmax(150px,1.3fr)_minmax(100px,0.7fr)_minmax(100px,0.8fr)_76px] items-center gap-3 border-b border-border/60 last:border-0 px-4 py-3">
                <span className="truncate font-mono text-xs">{item.name || 'Unnamed task'}</span>
                <span className="truncate font-mono text-xs text-muted-foreground" title={summary}>{summary}</span>
                <span className="truncate text-xs text-muted-foreground" title={item.depends.join(', ')}>{item.depends.length ? item.depends.join(', ') : '—'}</span>
                <span className="truncate text-xs text-muted-foreground" title={scheduleLabel(item.schedule)}>{scheduleLabel(item.schedule)}</span>
                <div className="flex items-center justify-end gap-0.5">
                  <Button variant="ghost" size="icon-xs" aria-label={`Edit ${item.name}`} title="Edit task" onClick={() => openEdit(idx)}><Icon icon={Edit03Icon} /></Button>
                  <Button variant="ghost" size="icon-xs" aria-label={`Run ${item.name}`} title="Run task" disabled={runningTask !== null} onClick={() => void runTask(item.name)}>
                    {runningTask === item.name ? <Icon icon={Loading01Icon} className="animate-spin" /> : <Icon icon={PlayIcon} />}
                  </Button>
                  <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" aria-label={`More actions for ${item.name}`} />}><Icon icon={MoreHorizontalIcon} /></DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => onRemove(idx)} className="text-destructive">Delete</DropdownMenuItem>
                  </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            )
          })}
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
  const [task, setTask] = useState<TaskDef>({ ...initialTask, executor: taskExecutor(initialTask) })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const executor = taskExecutor(initialTask)
    setTask({
      ...initialTask,
      depends: [...initialTask.depends],
      executor: executor.type === 'addon_operation' ? { ...executor } : executor,
    })
    setError(null)
  }, [open, initialTask])

  const executor = task.executor
  const isAddonOperation = executor.type === 'addon_operation'

  const { data: addonOperations = [] } = useQuery({
    queryKey: ['session-task-addon-operations'],
    queryFn: async () => {
      const [server, session] = await Promise.all([
        addonCache.getServerOperations(),
        addonCache.getSessionOperations(),
      ])
      return [...server, ...session]
    },
    enabled: open && isAddonOperation,
    staleTime: 30_000,
  })

  const selectedOperation = useMemo(
    () => isAddonOperation
      ? addonOperations.find(operation =>
          operation.addonId === executor.addon_id &&
          operation.name === executor.operation &&
          operation.kind === executor.kind &&
          operation.scope === executor.scope)
      : undefined,
    [addonOperations, executor, isAddonOperation],
  )

  const paramsParseError = useMemo(() => {
    if (!isAddonOperation) return null
    const params = executor.params?.trim() || '{}'
    try {
      JSON.parse(params)
      return null
    } catch (parseError) {
      return `Parameters must be valid JSON: ${parseError instanceof Error ? parseError.message : String(parseError)}`
    }
  }, [executor, isAddonOperation])

  const canSubmit =
    !saving &&
    task.name.trim().length > 0 &&
    (isAddonOperation
      ? executor.addon_id.trim().length > 0 &&
        executor.operation.trim().length > 0 &&
        !paramsParseError
      : task.script.trim().length > 0)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit) return
    let cleanTask: TaskDef
    if (task.executor.type === 'addon_operation') {
      const target = task.executor
      const params = target.params?.trim() || '{}'
      let normalizedParams: string
      try {
        normalizedParams = JSON.stringify(JSON.parse(params))
      } catch (parseError) {
        setError(`Parameters must be valid JSON: ${parseError instanceof Error ? parseError.message : String(parseError)}`)
        return
      }
      cleanTask = {
        name: task.name.trim(),
        script: '',
        executor: {
          type: 'addon_operation',
          addon_id: target.addon_id.trim(),
          operation: target.operation.trim(),
          kind: target.kind,
          scope: target.scope,
          params: normalizedParams,
        },
        description: task.description.trim(),
        depends: task.depends,
        schedule: task.schedule,
      }
    } else {
      cleanTask = {
        name: task.name.trim(),
        script: task.script,
        executor: { type: 'script' },
        description: task.description.trim(),
        depends: task.depends,
        schedule: task.schedule,
      }
    }
    setSaving(true)
    setError(null)
    try {
      await onSave(cleanTask)
      onOpenChange(false)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save the task. Check the values and try again.')
    } finally {
      setSaving(false)
    }
  }

  const selectedOperationKey = selectedOperation ? operationKey(selectedOperation) : ''

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="sm:max-w-3xl">
        <DialogTitle>{initialTask.name ? 'Edit Task' : 'Create Task'}</DialogTitle>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field><FieldLabel>Name</FieldLabel><Input autoFocus value={task.name} onChange={event => setTask(current => ({ ...current, name: event.target.value }))} placeholder="e.g. build" className="font-mono" /></Field>
            <Field><FieldLabel>Description (optional)</FieldLabel><Input value={task.description} onChange={event => setTask(current => ({ ...current, description: event.target.value }))} placeholder="What this task does" /></Field>
          </div>
          <Field>
            <FieldLabel>Executor</FieldLabel>
            <Select
              value={executor.type}
              onValueChange={value => setTask(current => ({
                ...current,
                executor: value === 'addon_operation' ? emptyAddonExecutor() : { type: 'script' },
              }))}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="script">Bash script</SelectItem>
                <SelectItem value="addon_operation">Add-on operation</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          {isAddonOperation ? (
            <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-medium"><Icon icon={ZapIcon} size="sm" /> Add-on operation</span>
                <span className="text-[10px] text-muted-foreground">Runs on this session's task runner</span>
              </div>
              <Field>
                <FieldLabel>Choose a declared operation</FieldLabel>
                <Select
                  value={selectedOperationKey}
                  onValueChange={value => {
                    const operation = addonOperations.find(item => operationKey(item) === value)
                    if (!operation) return
                    setTask(current => current.executor.type === 'addon_operation' ? {
                      ...current,
                      executor: {
                        ...current.executor,
                        addon_id: operation.addonId,
                        operation: operation.name,
                        kind: operation.kind,
                        scope: operation.scope === 'server' ? 'server' : 'session',
                        params: '{}',
                      },
                    } : current)
                    setError(null)
                  }}
                >
                  <SelectTrigger><SelectValue placeholder="Select an operation…" /></SelectTrigger>
                  <SelectContent>
                    {addonOperations.map(operation => (
                      <SelectItem key={operationKey(operation)} value={operationKey(operation)}>
                        {operation.addonName} · {operationTitle(operation)} · {operation.kind} · {operation.scope}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {addonOperations.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">No server or session operations were found in installed add-ons. Enter the operation details manually below.</p>
                ) : selectedOperation?.description ? (
                  <p className="text-[11px] text-muted-foreground">{selectedOperation.description}</p>
                ) : null}
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Add-on ID</FieldLabel>
                  <Input
                    value={executor.addon_id}
                    onChange={event => setTask(current => current.executor.type === 'addon_operation' ? { ...current, executor: { ...current.executor, addon_id: event.target.value } } : current)}
                    placeholder="e.g. sh.zem.base"
                    className="font-mono"
                  />
                </Field>
                <Field>
                  <FieldLabel>Operation</FieldLabel>
                  <Input
                    value={executor.operation}
                    onChange={event => setTask(current => current.executor.type === 'addon_operation' ? { ...current, executor: { ...current.executor, operation: event.target.value } } : current)}
                    placeholder="e.g. repository_status"
                    className="font-mono"
                  />
                </Field>
                <Field>
                  <FieldLabel>Kind</FieldLabel>
                  <Select
                    value={executor.kind}
                    onValueChange={value => setTask(current => current.executor.type === 'addon_operation' ? { ...current, executor: { ...current.executor, kind: value as TaskOperationKind } } : current)}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="query">Query (read)</SelectItem>
                      <SelectItem value="mutation">Mutation (write)</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Scope</FieldLabel>
                  <Select
                    value={executor.scope}
                    onValueChange={value => setTask(current => current.executor.type === 'addon_operation' ? { ...current, executor: { ...current.executor, scope: value as TaskOperationScope } } : current)}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="server">Server</SelectItem>
                      <SelectItem value="session">Session</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <Field>
                <FieldLabel>Parameters (JSON)</FieldLabel>
                <Textarea
                  value={executor.params ?? '{}'}
                  onChange={event => setTask(current => current.executor.type === 'addon_operation' ? { ...current, executor: { ...current.executor, params: event.target.value } } : current)}
                  placeholder="{}"
                  spellCheck={false}
                  className="min-h-24 font-mono text-xs"
                />
                {paramsParseError ? (
                  <p role="alert" className="text-[11px] text-destructive">{paramsParseError}</p>
                ) : (
                  <p className="text-[11px] text-muted-foreground">Passed as the operation's JSON params when the task runs. Empty means {'{}'}.</p>
                )}
              </Field>
            </div>
          ) : (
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
          )}
          <Field>
            <FieldLabel>Dependencies (optional)</FieldLabel>
            <Input value={task.depends.join(', ')} onChange={event => setTask(current => ({ ...current, depends: event.target.value.split(',').map(name => name.trim()).filter(Boolean) }))} placeholder="e.g. install, test" />
          </Field>
          <div className="grid gap-3 rounded-lg bg-muted p-3 sm:grid-cols-2">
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
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" className="w-32" disabled={!canSubmit}>{saving ? 'Saving…' : initialTask.name ? 'Save' : 'Create'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
