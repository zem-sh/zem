import { useState, useEffect, useCallback } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { useTilingStore } from '@/store/tiling-store'
import { tasksApi, envApi, devToolsApi, type Task, type EnvVar, type DevTool } from '@/lib/api'
import { Play, Plus, Trash2, RefreshCw, Wrench, Terminal, Package } from 'lucide-react'

interface WorkspaceToolsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  tab?: 'tasks' | 'env' | 'tools'
}

export function WorkspaceToolsDialog({ open, onOpenChange, tab: initialTab = 'tasks' }: WorkspaceToolsDialogProps) {
  const [tab, setTab] = useState(initialTab)

  useEffect(() => {
    setTab(initialTab)
  }, [initialTab])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-150 h-[60vh] overflow-hidden flex flex-col p-0 gap-0 bg-background">
        <DialogTitle className="sr-only">Workspace Tools</DialogTitle>
        <Tabs value={tab} onValueChange={setTab} className="flex-1 flex flex-col overflow-hidden p-2">
          <div className="flex items-center justify-between shrink-0">
            <TabsList>
              <TabsTrigger value="tasks" className="gap-1.5">
                <Play className="size-3.5" />
                Tasks
              </TabsTrigger>
              <TabsTrigger value="env" className="gap-1.5">
                <Terminal className="size-3.5" />
                Env Vars
              </TabsTrigger>
              <TabsTrigger value="tools" className="gap-1.5">
                <Package className="size-3.5" />
                Dev Tools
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
            <TabsContent value="tools">
              <DevToolsTab />
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}

function TasksTab() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [loading, setLoading] = useState(true)
  const [running, setRunning] = useState<string | null>(null)
  const [result, setResult] = useState<{ name: string; exitCode: number; output: string } | null>(null)
  const focusedWs = useTilingStore(s => s.focusedWs)
  const workspaces = useTilingStore(s => s.workspaces)
  const workspaceUuid = workspaces[focusedWs]?.uuid

  const loadTasks = useCallback(async () => {
    if (!workspaceUuid) return
    setLoading(true)
    try {
      const items = await tasksApi.list(workspaceUuid)
      setTasks(items)
    } catch {
      setTasks([])
    } finally {
      setLoading(false)
    }
  }, [workspaceUuid])

  useEffect(() => {
    if (workspaceUuid) loadTasks()
  }, [workspaceUuid, loadTasks])

  const runTask = async (task: Task) => {
    if (!workspaceUuid) return
    setRunning(task.name)
    setResult(null)
    try {
      const res = await tasksApi.run(workspaceUuid, task.name)
      setResult({ name: task.name, exitCode: res.exit_code, output: res.output })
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
          No tasks defined for this workspace.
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
                <div className="text-xs text-muted-foreground truncate">{task.command}</div>
                {task.description && (
                  <div className="text-xs text-muted-foreground/70">{task.description}</div>
                )}
              </div>
              <button
                onClick={() => runTask(task)}
                disabled={running === task.name}
                className="opacity-0 group-hover:opacity-100 p-1.5 rounded-md hover:bg-accent transition-opacity"
              >
                <Play className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      {result && (
        <div className={`p-3 rounded-lg text-xs font-mono ${result.exitCode === 0 ? 'bg-green-500/10 text-green-500' : 'bg-red-500/10 text-red-500'}`}>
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
  const [newKey, setNewKey] = useState('')
  const [newValue, setNewValue] = useState('')
  const focusedWs = useTilingStore(s => s.focusedWs)
  const workspaces = useTilingStore(s => s.workspaces)
  const workspaceUuid = workspaces[focusedWs]?.uuid

  const loadVars = useCallback(async () => {
    if (!workspaceUuid) return
    setLoading(true)
    try {
      const items = await envApi.list(workspaceUuid)
      setVars(items)
    } catch {
      setVars([])
    } finally {
      setLoading(false)
    }
  }, [workspaceUuid])

  useEffect(() => {
    if (workspaceUuid) loadVars()
  }, [workspaceUuid, loadVars])

  const addVar = async () => {
    if (!workspaceUuid || !newKey.trim()) return
    try {
      await envApi.set(workspaceUuid, newKey.trim(), newValue)
      setNewKey('')
      setNewValue('')
      loadVars()
    } catch (e) {
      console.error('Failed to add env var:', e)
    }
  }

  const removeVar = async (key: string) => {
    if (!workspaceUuid) return
    try {
      await envApi.remove(workspaceUuid, key)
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
      <div className="flex gap-2">
        <input
          type="text"
          placeholder="KEY"
          value={newKey}
          onChange={e => setNewKey(e.target.value)}
          className="flex-1 px-2 py-1 text-sm rounded-md border border-border bg-background"
        />
        <input
          type="text"
          placeholder="value"
          value={newValue}
          onChange={e => setNewValue(e.target.value)}
          className="flex-1 px-2 py-1 text-sm rounded-md border border-border bg-background"
        />
        <button
          onClick={addVar}
          disabled={!newKey.trim()}
          className="p-1.5 rounded-md hover:bg-accent disabled:opacity-50"
        >
          <Plus className="size-4" />
        </button>
      </div>
      {vars.length === 0 ? (
        <div className="text-center text-muted-foreground py-8">
          No environment variables defined.
        </div>
      ) : (
        <div className="space-y-1">
          {vars.map(v => (
            <div
              key={v.key}
              className="flex items-center gap-2 p-2 rounded-lg hover:bg-accent/50 group font-mono text-xs"
            >
              <span className="text-primary font-semibold">{v.key}</span>
              <span className="text-muted-foreground">=</span>
              <span className="flex-1 truncate text-muted-foreground">{v.value}</span>
              <button
                onClick={() => removeVar(v.key)}
                className="opacity-0 group-hover:opacity-10 p-1.5 rounded-md hover:bg-destructive/10 hover:text-destructive transition-opacity"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function DevToolsTab() {
  const [tools, setTools] = useState<DevTool[]>([])
  const [loading, setLoading] = useState(true)
  const focusedWs = useTilingStore(s => s.focusedWs)
  const workspaces = useTilingStore(s => s.workspaces)
  const workspaceUuid = workspaces[focusedWs]?.uuid

  const loadTools = useCallback(async () => {
    if (!workspaceUuid) return
    setLoading(true)
    try {
      const items = await devToolsApi.list(workspaceUuid)
      setTools(items)
    } catch {
      setTools([])
    } finally {
      setLoading(false)
    }
  }, [workspaceUuid])

  useEffect(() => {
    if (workspaceUuid) loadTools()
  }, [workspaceUuid, loadTools])

  const toggleInstall = async (tool: DevTool) => {
    if (!workspaceUuid) return
    try {
      if (tool.installed) {
        await devToolsApi.uninstall(workspaceUuid, tool.name)
      } else {
        await devToolsApi.install(workspaceUuid, tool.name)
      }
      loadTools()
    } catch (e) {
      console.error('Failed to toggle install:', e)
    }
  }

  if (loading) {
    return <div className="p-4 text-center text-muted-foreground">Loading dev tools...</div>
  }

  return (
    <div className="space-y-3 p-2">
      {tools.length === 0 ? (
        <div className="text-center text-muted-foreground py-8">
          No dev tools configured.
        </div>
      ) : (
        <div className="space-y-1">
          {tools.map(tool => (
            <div
              key={tool.name}
              className="flex items-center gap-2 p-2 rounded-lg hover:bg-accent/50 group"
            >
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium">{tool.name}</div>
                <div className="text-xs text-muted-foreground">
                  {tool.version} • {tool.source}
                </div>
              </div>
              <button
                onClick={() => toggleInstall(tool)}
                className={`px-2 py-1 text-xs rounded-md transition-colors ${
                  tool.installed
                    ? 'bg-destructive/10 text-destructive hover:bg-destructive/20'
                    : 'bg-primary/10 text-primary hover:bg-primary/20'
                }`}
              >
                {tool.installed ? 'Uninstall' : 'Install'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
