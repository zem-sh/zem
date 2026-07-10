import { useState, useEffect } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { TasksTab } from './tasks'
import { EnvVarsTab } from './env'
import { EnvironmentsTab } from './environments'
import type { Environment } from '@/lib/api'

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

const settingsNav = [
  { value: 'tasks', label: 'Tasks' },
  { value: 'environments', label: 'Environments' },
  { value: 'variables', label: 'Variables' },
]

export function WorkspaceSettingsDialog({
  open,
  onOpenChange,
  workspaceId,
  workspaceName,
}: WorkspaceSettingsDialogProps) {
  const [tab, setTab] = useState('tasks')
  const [tasks, setTasks] = useState<TaskDef[]>([])
  const [environments, setEnvironments] = useState<Environment[]>([])
  const [activeEnvironmentId, setActiveEnvironmentId] = useState<number | null>(null)
  const [selectedEnvName, setSelectedEnvName] = useState<string>('')
  const [envVars, setEnvVars] = useState<EnvVar[]>([])
  const [loadingTasks, setLoadingTasks] = useState(true)
  const [loadingEnvironments, setLoadingEnvironments] = useState(true)
  const [loadingEnv, setLoadingEnv] = useState(true)

  useEffect(() => {
    if (open && workspaceId) {
      loadTasks()
      loadEnvironments()
    }
  }, [open, workspaceId])

  useEffect(() => {
    if (open && workspaceId && environments.length > 0) {
      loadActiveEnvironment()
    }
  }, [open, workspaceId, environments])

  useEffect(() => {
    if (open && workspaceId && selectedEnvName) {
      loadEnvVars()
    }
  }, [open, workspaceId, selectedEnvName])

  const loadTasks = async () => {
    setLoadingTasks(true)
    try {
      const { tasksApi } = await import('@/lib/api')
      const items = await tasksApi.list(workspaceId)
      setTasks(items.map((t: any) => ({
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

  const loadEnvironments = async () => {
    setLoadingEnvironments(true)
    try {
      const { environmentApi } = await import('@/lib/api')
      const items = await environmentApi.list(workspaceId)
      setEnvironments(items)
    } catch {
      setEnvironments([])
    } finally {
      setLoadingEnvironments(false)
    }
  }

  const loadActiveEnvironment = async () => {
    try {
      const { environmentApi } = await import('@/lib/api')
      const result = await environmentApi.getActive(workspaceId)
      setActiveEnvironmentId(result.activeEnvironmentId)
      if (result.activeEnvironmentId) {
        const env = environments.find(e => e.id === result.activeEnvironmentId)
        if (env) setSelectedEnvName(env.name)
      } else if (environments.length > 0) {
        setSelectedEnvName(environments[0].name)
      }
    } catch {
      if (environments.length > 0) {
        setSelectedEnvName(environments[0].name)
      }
    }
  }

  const loadEnvVars = async () => {
    setLoadingEnv(true)
    try {
      const { envApi } = await import('@/lib/api')
      const items = await envApi.list(workspaceId, selectedEnvName)
      setEnvVars(items)
    } catch {
      setEnvVars([])
    } finally {
      setLoadingEnv(false)
    }
  }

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

  const addEnvironment = async (name: string) => {
    try {
      const { environmentApi } = await import('@/lib/api')
      await environmentApi.create(workspaceId, name)
      loadEnvironments()
    } catch (e) {
      console.error('Failed to add environment:', e)
    }
  }

  const deleteEnvironment = async (id: number) => {
    try {
      const { environmentApi } = await import('@/lib/api')
      await environmentApi.delete(id)
      if (activeEnvironmentId === id) {
        setActiveEnvironmentId(null)
        setSelectedEnvName('')
      }
      loadEnvironments()
    } catch (e) {
      console.error('Failed to delete environment:', e)
    }
  }

  const setActiveEnvironment = async (id: number) => {
    try {
      const { environmentApi } = await import('@/lib/api')
      await environmentApi.setActive(workspaceId, id)
      setActiveEnvironmentId(id)
      const env = environments.find(e => e.id === id)
      if (env) setSelectedEnvName(env.name)
    } catch (e) {
      console.error('Failed to set active environment:', e)
    }
  }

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
        <nav className="w-60 shrink-0 border-r border-border flex flex-col gap-1 bg-background">
          <div className="px-3 py-4 border-b border-border">
            <h2 className="text-sm font-semibold text-foreground truncate">{workspaceName}</h2>
            <span className="text-[10px] text-muted-foreground">Workspace Settings</span>
          </div>
          {settingsNav.map(item => (
            <button
              key={item.value}
              onClick={() => setTab(item.value)}
              className={`text-left text-xs px-3 py-2 rounded-lg transition-colors cursor-pointer ${tab === item.value
                ? 'text-foreground font-medium'
                : 'text-muted-foreground hover:text-foreground'
                }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="flex-1 overflow-auto scrollbar-none p-4">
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
          {tab === 'environments' && (
            <EnvironmentsTab
              environments={environments}
              activeEnvironmentId={activeEnvironmentId}
              loading={loadingEnvironments}
              onAdd={addEnvironment}
              onDelete={deleteEnvironment}
              onSetActive={setActiveEnvironment}
            />
          )}
          {tab === 'variables' && (
            <div className="space-y-4">
              {environments.length > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">Environment:</span>
                  <select
                    value={selectedEnvName}
                    onChange={e => setSelectedEnvName(e.target.value)}
                    className="text-xs px-2 py-1 bg-input border border-border rounded"
                  >
                    {environments.map(env => (
                      <option key={env.id} value={env.name}>{env.name}</option>
                    ))}
                  </select>
                </div>
              )}
              {selectedEnvName ? (
                <EnvVarsTab
                  vars={envVars}
                  loading={loadingEnv}
                  onAdd={addEnvVar}
                  onUpdate={updateEnvVar}
                  onRemove={removeEnvVar}
                  onSave={saveEnvVar}
                  environment={selectedEnvName}
                />
              ) : (
                <p className="text-xs text-muted-foreground p-2">Create an environment first.</p>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
