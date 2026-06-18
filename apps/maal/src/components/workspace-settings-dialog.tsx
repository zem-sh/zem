import { useState, useEffect } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Plus, MoreHorizontal, Trash2, Play } from 'lucide-react'
import { timeAgo } from '@/lib/api'

// ─── Types ─────────────────────────────────────────────────────────────────

interface TaskDef {
  name: string
  command: string
  description: string
  depends: string[]
}

interface EnvVar {
  key: string
  value: string
  environment: string
  created_at: string
  updated_at: string
}

interface WorkspaceSettingsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  workspaceId: number
  workspaceName: string
}

// ─── Nav Items ─────────────────────────────────────────────────────────────

const settingsNav = [
  { value: 'tasks', label: 'Tasks', icon: Play },
  { value: 'env', label: 'Env Vars', icon: Plus },
]

// ─── Main Dialog ───────────────────────────────────────────────────────────

export function WorkspaceSettingsDialog({
  open,
  onOpenChange,
  workspaceId,
  workspaceName,
}: WorkspaceSettingsDialogProps) {
  const [tab, setTab] = useState('tasks')
  const [tasks, setTasks] = useState<TaskDef[]>([])
  const [envVars, setEnvVars] = useState<EnvVar[]>([])
  const [loadingTasks, setLoadingTasks] = useState(true)
  const [loadingEnv, setLoadingEnv] = useState(true)

  // Load env vars when dialog opens
  useEffect(() => {
    if (open && workspaceId) {
      loadTasks()
      loadEnvVars()
    }
  }, [open, workspaceId])

  const loadTasks = async () => {
    setLoadingTasks(true)
    try {
      const { tasksApi } = await import('@/lib/api')
      const items = await tasksApi.list(workspaceId)
      setTasks(items.map(t => ({
        name: t.name,
        command: t.command,
        description: t.description,
        depends: t.depends,
      })))
    } catch {
      setTasks([])
    } finally {
      setLoadingTasks(false)
    }
  }

  const loadEnvVars = async () => {
    setLoadingEnv(true)
    try {
      const { envApi } = await import('@/lib/api')
      const items = await envApi.list(workspaceId)
      setEnvVars(items)
    } catch {
      setEnvVars([])
    } finally {
      setLoadingEnv(false)
    }
  }

  // ─── Tasks mutations ─────────────────────────────────────────────────────

  const addTask = async () => {
    const newTask: TaskDef = { name: '', command: '', description: '', depends: [] }
    setTasks([...tasks, newTask])
  }

  const updateTask = async (idx: number, task: TaskDef) => {
    const newTasks = [...tasks]
    newTasks[idx] = task
    setTasks(newTasks)
  }

  const removeTask = async (idx: number) => {
    const task = tasks[idx]
    try {
      const { tasksApi } = await import('@/lib/api')
      await tasksApi.remove(workspaceId, task.name)
      setTasks(tasks.filter((_, i) => i !== idx))
    } catch (e) {
      console.error('Failed to remove task:', e)
    }
  }

  const saveTask = async (idx: number) => {
    const task = tasks[idx]
    if (!task.name.trim() || !task.command.trim()) return
    try {
      const { tasksApi } = await import('@/lib/api')
      await tasksApi.add(workspaceId, task.name, task.command, task.description, task.depends)
    } catch (e) {
      console.error('Failed to save task:', e)
    }
  }

  // ─── Env mutations ───────────────────────────────────────────────────────

  const addEnvVar = async (key: string, value: string, environment: string) => {
    try {
      const { envApi } = await import('@/lib/api')
      await envApi.set(workspaceId, key, value, environment)
      loadEnvVars()
    } catch (e) {
      console.error('Failed to add env var:', e)
    }
  }

  const updateEnvVar = async (idx: number, varData: EnvVar) => {
    const newVars = [...envVars]
    newVars[idx] = varData
    setEnvVars(newVars)
  }

  const removeEnvVar = async (idx: number) => {
    const v = envVars[idx]
    try {
      const { envApi } = await import('@/lib/api')
      await envApi.remove(workspaceId, v.key, v.environment)
      setEnvVars(envVars.filter((_, i) => i !== idx))
    } catch (e) {
      console.error('Failed to remove env var:', e)
    }
  }

  const saveEnvVar = async (idx: number) => {
    const v = envVars[idx]
    if (!v.key.trim()) return
    try {
      const { envApi } = await import('@/lib/api')
      await envApi.set(workspaceId, v.key, v.value, v.environment)
    } catch (e) {
      console.error('Failed to save env var:', e)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-6xl h-[60vh] overflow-hidden flex p-0 gap-0 bg-playground">
        <DialogTitle className="sr-only">Workspace Settings — {workspaceName}</DialogTitle>
        <nav className="w-60 shrink-0 border-r border-border p-2 flex flex-col gap-1 bg-background">
          <div className="px-3 py-2 mb-2">
            <h2 className="text-xs font-semibold text-foreground truncate">{workspaceName}</h2>
            <span className="text-[10px] text-muted-foreground">Workspace Settings</span>
          </div>
          {settingsNav.map(item => (
            <button
              key={item.value}
              onClick={() => setTab(item.value)}
              className={`text-left text-xs px-3 py-2 rounded-lg transition-colors cursor-pointer flex items-center gap-2 ${tab === item.value
                ? 'text-foreground font-medium'
                : 'text-muted-foreground hover:text-foreground'
                }`}
            >
              <item.icon className="size-3.5" />
              {item.label}
            </button>
          ))}
        </nav>
        <div className="flex-1 overflow-auto scrollbar-none p-4 flex flex-col">
          <div className="flex-1">
            {tab === 'tasks' && (
              <TasksTab
                tasks={tasks}
                loading={loadingTasks}
                onAdd={addTask}
                onUpdate={updateTask}
                onRemove={removeTask}
                onSave={saveTask}
              />
            )}
            {tab === 'env' && (
              <EnvVarsTab
                vars={envVars}
                loading={loadingEnv}
                onAdd={addEnvVar}
                onUpdate={updateEnvVar}
                onRemove={removeEnvVar}
                onSave={saveEnvVar}
              />
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ─── Tasks Tab ─────────────────────────────────────────────────────────────

function TasksTab({
  tasks,
  loading,
  onAdd,
  onUpdate,
  onRemove,
  onSave,
}: {
  tasks: TaskDef[]
  loading: boolean
  onAdd: () => void
  onUpdate: (idx: number, task: TaskDef) => void
  onRemove: (idx: number) => void
  onSave: (idx: number) => void
}) {
  if (loading) {
    return <div className="p-4 text-center text-muted-foreground">Loading tasks...</div>
  }

  return (
    <div className="space-y-2">
      <h1 className="text-muted-foreground p-3 text-[11px]">TASKS</h1>
      <div className="bg-card border border-border p-2 rounded-xl">
        {tasks.length === 0 && (
          <p className="text-xs text-muted-foreground p-2">No tasks configured.</p>
        )}
        {tasks.map((task, i) => (
          <div key={i}>
            {i > 0 && <Separator className="my-2" />}
            <div className="p-2 space-y-2">
              <div className="flex gap-2">
                <Input
                  value={task.name}
                  onChange={e => onUpdate(i, { ...task, name: e.target.value })}
                  placeholder="task name"
                  className="flex-1"
                />
                <Button variant="ghost" size="icon-xs" onClick={() => onRemove(i)}>
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
              <Input
                value={task.command}
                onChange={e => onUpdate(i, { ...task, command: e.target.value })}
                placeholder="command"
              />
              <Input
                value={task.description}
                onChange={e => onUpdate(i, { ...task, description: e.target.value })}
                placeholder="description (optional)"
              />
              <Input
                value={task.depends.join(', ')}
                onChange={e => onUpdate(i, { ...task, depends: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })}
                placeholder="depends (comma-separated, optional)"
              />
              <Button variant="outline" size="sm" onClick={() => onSave(i)} className="w-full">
                Save
              </Button>
            </div>
          </div>
        ))}
        <Separator className="my-2" />
        <Button variant="ghost" size="sm" onClick={onAdd} className="w-full gap-1.5">
          <Plus className="size-3.5" /> Add Task
        </Button>
      </div>
    </div>
  )
}

// ─── Env Vars Tab ──────────────────────────────────────────────────────────

function EnvVarsTab({
  vars,
  loading,
  onAdd,
  onUpdate,
  onRemove,
  onSave,
}: {
  vars: EnvVar[]
  loading: boolean
  onAdd: (key: string, value: string, environment: string) => void
  onUpdate: (idx: number, v: EnvVar) => void
  onRemove: (idx: number) => void
  onSave: (idx: number) => void
}) {
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingIdx, setEditingIdx] = useState<number | null>(null)
  const [editKey, setEditKey] = useState('')
  const [editValue, setEditValue] = useState('')
  const [editEnv, setEditEnv] = useState('development')

  const openAddDialog = () => {
    setEditingIdx(null)
    setEditKey('')
    setEditValue('')
    setEditEnv('development')
    setDialogOpen(true)
  }

  const openEditDialog = (idx: number, v: EnvVar) => {
    setEditingIdx(idx)
    setEditKey(v.key)
    setEditValue(v.value)
    setEditEnv(v.environment)
    setDialogOpen(true)
  }

  const handleSave = () => {
    if (!editKey.trim()) return
    if (editingIdx !== null) {
      const original = vars[editingIdx]
      onUpdate(editingIdx, { 
        key: editKey, 
        value: editValue, 
        environment: editEnv,
        created_at: original.created_at,
        updated_at: original.updated_at
      })
      onSave(editingIdx)
    } else {
      onAdd(editKey, editValue, editEnv)
    }
    setDialogOpen(false)
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 p-3">
        <Button variant="ghost" size="sm" onClick={openAddDialog} className="ml-auto gap-1.5">
          <Plus className="size-3.5" /> Add Variable
        </Button>
      </div>
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        {loading ? (
          <p className="text-xs text-muted-foreground p-4 text-center">Loading env vars...</p>
        ) : vars.length === 0 ? (
          <p className="text-xs text-muted-foreground p-4 text-center">No environment variables configured.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[150px]">Key</TableHead>
                <TableHead>Value</TableHead>
                <TableHead className="w-[120px]">Environment</TableHead>
                <TableHead className="w-[100px]">Updated</TableHead>
                <TableHead className="w-[50px]"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {vars.map((v, i) => (
                <TableRow key={i}>
                  <TableCell className="font-mono text-xs">{v.key}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">{v.value}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{v.environment}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{timeAgo(v.updated_at)}</TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger>
                        <Button variant="ghost" size="icon" className="size-6">
                          <MoreHorizontal className="size-3" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => openEditDialog(i, v)}>
                          Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onRemove(i)} className="text-destructive">
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogTitle>{editingIdx !== null ? 'Edit Variable' : 'Add Variable'}</DialogTitle>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <label className="text-xs font-medium text-muted-foreground">Key</label>
              <Input
                value={editKey}
                onChange={e => setEditKey(e.target.value)}
                placeholder="e.g. DATABASE_URL"
                className="font-mono text-sm"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-medium text-muted-foreground">Value</label>
              <Input
                value={editValue}
                onChange={e => setEditValue(e.target.value)}
                placeholder="e.g. postgres://localhost:5432/mydb"
                className="font-mono text-sm"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-medium text-muted-foreground">Environment</label>
              <Input
                value={editEnv}
                onChange={e => setEditEnv(e.target.value)}
                placeholder="e.g. development"
                className="text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleSave} disabled={!editKey.trim()}>Save</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
