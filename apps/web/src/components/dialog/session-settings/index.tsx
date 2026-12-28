import { useMemo, useState, useEffect } from 'react'
import { Layers01Icon, Settings01Icon, Task01Icon, VariableIcon } from '@hugeicons/core-free-icons'
import { DialogLayout, type DialogNavItem } from '../dialog-layout'
import { DialogSection } from '../shared'
import { TasksTab, taskExecutor, type TaskDef } from './tasks'
import { EnvVarsTab } from './env'
import { EnvironmentsTab } from './environments'
import { GeneralTab } from './general'
import { useLayoutStore } from '@/store/layout-store'
import { invalidateQueries } from '@/lib/queries'
import { sessionApi } from '@/lib/api'
import type { Environment } from '@/lib/api'
import {
  SESSION_SETTINGS_SEARCH_ITEMS,
  buildSessionEnvironmentSearchItems,
  buildSessionTaskSearchItems,
  buildSessionVariableSearchItems,
} from './search'


interface EnvVar {
  key: string
  value: string
  environment: string
  created_at: string
  updated_at: string
}

interface SessionSettingsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  sessionId: number
  sessionName: string
}

const settingsNav: DialogNavItem[] = [
  { value: 'general', label: 'General', icon: Settings01Icon },
  { value: 'tasks', label: 'Tasks', icon: Task01Icon },
  { value: 'environments', label: 'Environments', icon: Layers01Icon },
  { value: 'variables', label: 'Variables', icon: VariableIcon },
]

export function SessionSettingsDialog({
  open,
  onOpenChange,
  sessionId,
  sessionName,
}: SessionSettingsDialogProps) {
  const [tab, setTab] = useState('general')
  const [tasks, setTasks] = useState<TaskDef[]>([])
  const [environments, setEnvironments] = useState<Environment[]>([])
  const [selectedEnvName, setSelectedEnvName] = useState<string>('')
  const [envVars, setEnvVars] = useState<EnvVar[]>([])
  const [loadingTasks, setLoadingTasks] = useState(true)
  const [loadingEnvironments, setLoadingEnvironments] = useState(true)
  const [loadingEnv, setLoadingEnv] = useState(true)
  const [sessionCwd, setSessionCwd] = useState<string | null>(null)
  const [sessionResolvedCwd, setSessionResolvedCwd] = useState<string | null>(null)
  const [sessionColor, setSessionColor] = useState<string | null>(null)
  const [sessionDefaultLayout, setSessionDefaultLayout] = useState<string | null>(null)
  const currentSession = useLayoutStore(s => s.sessions.find(w => w.id === sessionId))

  const searchItems = useMemo(
    () => [
      ...SESSION_SETTINGS_SEARCH_ITEMS,
      ...buildSessionTaskSearchItems(tasks),
      ...buildSessionEnvironmentSearchItems(environments),
      ...buildSessionVariableSearchItems(envVars),
    ],
    [tasks, environments, envVars],
  )

  useEffect(() => {
    if (open && sessionId) {
      setTab('general')
      loadSession()
      loadTasks()
      loadEnvironments()
    }
  }, [open, sessionId])

  const loadSession = async () => {
    try {
      const p = await sessionApi.get(sessionId)
      setSessionCwd(p.cwd)
      setSessionResolvedCwd(p.resolved_cwd)
      setSessionColor(p.color ?? null)
      setSessionDefaultLayout(p.default_layout_type ?? null)
    } catch {
      setSessionCwd(null)
      setSessionResolvedCwd(null)
      setSessionColor(null)
      setSessionDefaultLayout(null)
    }
  }

  useEffect(() => {
    if (open && sessionId && environments.length > 0) {
      loadActiveEnvironment()
    }
  }, [open, sessionId, environments])

  useEffect(() => {
    if (open && sessionId) {
      loadEnvVars()
    }
  }, [open, sessionId])

  const loadTasks = async () => {
    setLoadingTasks(true)
    try {
      const { tasksApi } = await import('@/lib/api')
      const items = await tasksApi.list(sessionId)
      setTasks(items.map((t: any) => ({
        name: t.name,
        script: t.script,
        executor: taskExecutor(t),
        description: t.description,
        depends: t.depends,
        schedule: t.schedule,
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
      const items = await environmentApi.list(sessionId)
      setEnvironments(items)
    } catch {
      setEnvironments([])
    } finally {
      setLoadingEnvironments(false)
    }
  }

  const loadActiveEnvironment = () => {
    const activeEnvId = currentSession?.activeEnvironmentId
    if (activeEnvId) {
      const env = environments.find(e => e.id === activeEnvId)
      if (env) setSelectedEnvName(env.name)
    } else if (environments.length > 0) {
      setSelectedEnvName(environments[0].name)
    }
  }

  const loadEnvVars = async () => {
    setLoadingEnv(true)
    try {
      const { envApi } = await import('@/lib/api')
      const items = await envApi.list(sessionId)
      setEnvVars(items)
    } catch {
      setEnvVars([])
    } finally {
      setLoadingEnv(false)
    }
  }

  const addTask = async (task: TaskDef) => {
    const { tasksApi } = await import('@/lib/api')
    await tasksApi.add(sessionId, task.name, task.script, task.description, task.depends, task.schedule, task.executor)
    await loadTasks()
  }

  const removeTask = async (idx: number) => {
    const task = tasks[idx]
    try {
      const { tasksApi } = await import('@/lib/api')
      await tasksApi.remove(sessionId, task.name)
      setTasks(tasks.filter((_, i) => i !== idx))
    } catch (e) {
      console.error('Failed to remove task:', e)
    }
  }

  const saveTask = async (idx: number, task: TaskDef) => {
    if (!task.name.trim()) return
    if (task.executor.type === 'script' && !task.script.trim()) return
    const previous = tasks[idx]
    const { tasksApi } = await import('@/lib/api')
    await tasksApi.add(sessionId, task.name, task.script, task.description, task.depends, task.schedule, task.executor)
    if (previous && previous.name !== task.name) await tasksApi.remove(sessionId, previous.name)
    await loadTasks()
  }

  const runTask = async (name: string) => {
    const { tasksApi } = await import('@/lib/api')
    await tasksApi.run(sessionId, name)
  }

  const addEnvironment = async (name: string) => {
    try {
      const { environmentApi } = await import('@/lib/api')
      await environmentApi.create(sessionId, name)
      loadEnvironments()
    } catch (e) {
      console.error('Failed to add environment:', e)
    }
  }

  const deleteEnvironment = async (id: number) => {
    try {
      const { environmentApi } = await import('@/lib/api')
      await environmentApi.delete(id)
      if (currentSession?.activeEnvironmentId === id) {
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
      await environmentApi.setActive(sessionId, id)
      const env = environments.find(e => e.id === id)
      if (env) setSelectedEnvName(env.name)
      invalidateQueries({ queryKey: ['sessions'] })
    } catch (e) {
      console.error('Failed to set active environment:', e)
    }
  }

  const addEnvVar = async (key: string, value: string, environments: string[]) => {
    try {
      const { envApi } = await import('@/lib/api')
      await Promise.all(environments.map(environment => envApi.set(sessionId, key, value, environment)))
      await loadEnvVars()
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
      await envApi.remove(sessionId, v.key, v.environment)
      setEnvVars(envVars.filter((_, i) => i !== idx))
    } catch (e) {
      console.error('Failed to remove env var:', e)
    }
  }

  const saveEnvVar = async (idx: number, v: EnvVar) => {
    if (!v.key.trim()) return
    try {
      const { envApi } = await import('@/lib/api')
      const previous = envVars[idx]
      if (previous && (previous.key !== v.key || previous.environment !== v.environment)) {
        await envApi.remove(sessionId, previous.key, previous.environment)
      }
      await envApi.set(sessionId, v.key, v.value, v.environment)
      await loadEnvVars()
    } catch (e) {
      console.error('Failed to save env var:', e)
    }
  }

  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title={sessionName}
      subtitle="Session Settings"
      navItems={settingsNav}
      activeTab={tab}
      onTabChange={setTab}
      searchItems={searchItems}
      searchPlaceholder="Search session settings..."
    >
      {tab === 'general' && (
        <GeneralTab
          sessionId={sessionId}
          currentColor={sessionColor}
          onColorChange={setSessionColor}
          currentDefaultLayout={sessionDefaultLayout}
          onDefaultLayoutChange={setSessionDefaultLayout}
          currentCwd={sessionCwd}
          resolvedCwd={sessionResolvedCwd}
          onResolvedCwdChange={setSessionResolvedCwd}
        />
      )}
      {tab === 'tasks' && (
        <TasksTab
          tasks={tasks}
          loading={loadingTasks}
          onAdd={addTask}
          onRemove={removeTask}
          onSave={saveTask}
          onRun={runTask}
        />
      )}
      {tab === 'environments' && (
        <EnvironmentsTab
          environments={environments}
          activeEnvironmentId={currentSession?.activeEnvironmentId ?? null}
          loading={loadingEnvironments}
          onAdd={addEnvironment}
          onDelete={deleteEnvironment}
          onSetActive={setActiveEnvironment}
        />
      )}
      {tab === 'variables' && (
        environments.length > 0 ? (
          <EnvVarsTab
            vars={envVars}
            loading={loadingEnv}
            onAdd={addEnvVar}
            onUpdate={updateEnvVar}
            onRemove={removeEnvVar}
            onSave={saveEnvVar}
            environment={selectedEnvName}
            environments={environments.map(env => env.name)}
          />
        ) : (
          <DialogSection
            title="ENVIRONMENT VARIABLES"
            itemId="session-variables"
            firstSection
            description="Values available to this session."
          >
            <p className="px-2 py-2 text-xs text-muted-foreground">Create an environment first.</p>
          </DialogSection>
        )
      )}
    </DialogLayout>
  )
}
