import { useState, useEffect, useCallback } from 'react'
import { useForm } from '@tanstack/react-form'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { useLayoutStore } from '@/store/layout-store'
import { tasksApi, envApi, type TaskMeta, type EnvVar } from '@/lib/api'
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
} from '@zem-sh/pane'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { HugeiconsIcon } from '@hugeicons/react'
import { MoreHorizontalIcon, PlayIcon, PlusIcon } from '@hugeicons/core-free-icons'
import { timeAgo } from '@/lib/api'

interface SessionToolsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  tab?: 'tasks' | 'env'
}

export function SessionToolsDialog({ open, onOpenChange, tab: initialTab = 'tasks' }: SessionToolsDialogProps) {
  const [tab, setTab] = useState(initialTab)

  useEffect(() => {
    setTab(initialTab)
  }, [initialTab])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-full h-[calc(var(--app-vh)_-_1rem)] max-sm:-translate-y-1/2 sm:max-w-150 sm:h-[calc(60vh/var(--app-zoom))] overflow-hidden flex flex-col p-0 gap-0 bg-background">
        <DialogTitle className="sr-only">Session Tools</DialogTitle>
        <Tabs value={tab} onValueChange={setTab} className="flex-1 flex flex-col overflow-hidden p-2">
          <div className="flex items-center justify-between shrink-0">
            <TabsList>
              <TabsTrigger value="tasks" className="gap-1.5">
                <HugeiconsIcon icon={PlayIcon} className="size-3.5" />
                Tasks
              </TabsTrigger>
              <TabsTrigger value="env" className="gap-1.5">
                <HugeiconsIcon icon={PlusIcon} className="size-3.5" />
                Env Vars
              </TabsTrigger>
            </TabsList>
          </div>
          <div className="flex-1 overflow-auto scrollbar-none">
            <TabsContent value="tasks">
              <TasksTab />
            </TabsContent>
            <TabsContent value="env">
              <EnvVarsTab />
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}

function TasksTab() {
  const [tasks, setTasks] = useState<TaskMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [running, setRunning] = useState<string | null>(null)
  const [result, setResult] = useState<{ name: string; exitCode: number; output: string } | null>(null)
  const focusedWs = useLayoutStore(s => s.focusedWs)
  const sessions = useLayoutStore(s => s.sessions)
  const sessionId = sessions[focusedWs]?.id

  const loadTasks = useCallback(async () => {
    if (!sessionId) return
    setLoading(true)
    try {
      const items = await tasksApi.list(sessionId)
      setTasks(items)
    } catch {
      setTasks([])
    } finally {
      setLoading(false)
    }
  }, [sessionId])

  useEffect(() => {
    if (sessionId) loadTasks()
  }, [sessionId, loadTasks])

  const runTask = async (task: TaskMeta) => {
    if (!sessionId) return
    setRunning(task.name)
    setResult(null)
    try {
      const res = await tasksApi.run(sessionId, task.name)
      setResult({ name: task.name, exitCode: res.exitCode, output: res.output })
    } catch (e) {
      setResult({ name: task.name, exitCode: 1, output: String(e) })
    } finally {
      setRunning(null)
    }
  }

  if (loading) {
    return <div className="p-4 text-center text-muted-foreground">Loading tasks...</div>
  }

  return (
    <div className="space-y-3 p-2">
      {tasks.length === 0 ? (
        <div className="text-center text-muted-foreground py-8">
          No tasks defined for this session.
        </div>
      ) : (
        <div className="space-y-1">
          {tasks.map(task => (
            <div
              key={task.name}
              className="flex items-center gap-2 p-2 rounded-lg hover:bg-accent/50 group"
            >
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium">{task.name}</div>
                <div className="text-xs text-muted-foreground truncate">{task.script.split('\n')[0]}</div>
                {task.description && (
                  <div className="text-xs text-muted-foreground">{task.description}</div>
                )}
              </div>
              <button
                onClick={() => runTask(task)}
                disabled={running === task.name}
                className="opacity-0 group-hover:opacity-100 p-1.5 rounded-md hover:bg-accent transition-opacity"
              >
                <HugeiconsIcon icon={PlayIcon} className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      {result && (
        <div className={`p-3 rounded-lg text-xs font-mono ${result.exitCode === 0 ? 'bg-green-500/10 text-green-800 dark:text-green-400' : 'bg-red-500/10 text-red-700 dark:text-red-400'}`}>
          <div className="font-semibold mb-1">{result.name} (exit {result.exitCode})</div>
          <pre className="whitespace-pre-wrap max-h-32 overflow-auto">{result.output}</pre>
        </div>
      )}
    </div>
  )
}

function EnvVarsTab() {
  const [vars, setVars] = useState<EnvVar[]>([])
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const focusedWs = useLayoutStore(s => s.focusedWs)
  const sessions = useLayoutStore(s => s.sessions)
  const sessionId = sessions[focusedWs]?.id

  const form = useForm({
    defaultValues: {
      key: '',
      value: '',
      environment: 'development',
    },
    onSubmit: async ({ value }) => {
      if (!sessionId || !value.key.trim()) return
      try {
        await envApi.set(sessionId, value.key.trim(), value.value, value.environment)
        form.reset()
        setDialogOpen(false)
        loadVars()
      } catch (e) {
        console.error('Failed to add env var:', e)
      }
    },
  })

  const loadVars = useCallback(async () => {
    if (!sessionId) return
    setLoading(true)
    try {
      const items = await envApi.list(sessionId)
      setVars(items)
    } catch {
      setVars([])
    } finally {
      setLoading(false)
    }
  }, [sessionId])

  useEffect(() => {
    if (sessionId) loadVars()
  }, [sessionId, loadVars])

  const removeVar = async (v: EnvVar) => {
    if (!sessionId) return
    try {
      await envApi.remove(sessionId, v.key, v.environment)
      loadVars()
    } catch (e) {
      console.error('Failed to remove env var:', e)
    }
  }

  if (loading) {
    return <div className="p-4 text-center text-muted-foreground">Loading env vars...</div>
  }

  return (
    <div className="space-y-3 p-2">
      <div className="flex justify-end">
        <Button variant="ghost" size="sm" onClick={() => setDialogOpen(true)} className="gap-1.5">
          <HugeiconsIcon icon={PlusIcon} className="size-3.5" /> Add Variable
        </Button>
      </div>
      {vars.length === 0 ? (
        <div className="text-center text-muted-foreground py-8">
          No environment variables defined.
        </div>
      ) : (
        <div className="bg-card border border-border rounded-xl overflow-hidden">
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
                          <HugeiconsIcon icon={MoreHorizontalIcon} className="size-3" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => removeVar(v)} className="text-destructive">
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogTitle>Add Variable</DialogTitle>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              e.stopPropagation()
              form.handleSubmit()
            }}
            className="space-y-4 py-2"
          >
            <div className="space-y-2">
              <label className="text-xs font-medium text-muted-foreground">Key</label>
              <form.Field
                name="key"
                children={(field) => (
                  <Input
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    placeholder="e.g. DATABASE_URL"
                    className="font-mono text-sm"
                  />
                )}
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-medium text-muted-foreground">Value</label>
              <form.Field
                name="value"
                children={(field) => (
                  <Input
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    placeholder="e.g. postgres://localhost:5432/mydb"
                    className="font-mono text-sm"
                  />
                )}
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-medium text-muted-foreground">Environment</label>
              <form.Field
                name="environment"
                children={(field) => (
                  <Input
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    placeholder="e.g. development"
                    className="text-sm"
                  />
                )}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={!form.state.values.key.trim()}>Save</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
