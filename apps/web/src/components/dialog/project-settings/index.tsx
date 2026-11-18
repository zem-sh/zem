import { useState, useEffect } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { TasksTab } from './tasks'
import { EnvVarsTab } from './env'
import { EnvironmentsTab } from './environments'
import { DirectoryTab } from './directory'
import { AppearanceTab } from './appearance'
import { useLayoutStore } from '@/store/layout-store'
import { useIsMobile } from '@/hooks/use-mobile'
import { TrafficLights } from '@/components/traffic-lights'
import { cn } from '@/lib/utils'
import { invalidateQueries } from '@/lib/queries'
import { projectApi } from '@/lib/api'
import type { Environment } from '@/lib/api'
import type { TaskSchedule } from '@/lib/api/types'

interface TaskDef {
  name: string
  script: string
  description: string
  depends: string[]
  schedule: TaskSchedule
}

interface EnvVar {
  key: string
  value: string
  environment: string
  created_at: string
  updated_at: string
}

interface ProjectSettingsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  projectName: string
}

const settingsNav = [
  { value: 'general', label: 'General' },
  { value: 'tasks', label: 'Tasks' },
  { value: 'environments', label: 'Environments' },
  { value: 'variables', label: 'Variables' },
]

export function ProjectSettingsDialog({
  open,
  onOpenChange,
  projectId,
  projectName,
}: ProjectSettingsDialogProps) {
  const [tab, setTab] = useState('general')
  const [tasks, setTasks] = useState<TaskDef[]>([])
  const [environments, setEnvironments] = useState<Environment[]>([])
  const [selectedEnvName, setSelectedEnvName] = useState<string>('')
  const [envVars, setEnvVars] = useState<EnvVar[]>([])
  const [loadingTasks, setLoadingTasks] = useState(true)
  const [loadingEnvironments, setLoadingEnvironments] = useState(true)
  const [loadingEnv, setLoadingEnv] = useState(true)
  const [projectCwd, setProjectCwd] = useState<string | null>(null)
  const [projectResolvedCwd, setProjectResolvedCwd] = useState<string | null>(null)
  const [projectColor, setProjectColor] = useState<string | null>(null)
  const currentProject = useLayoutStore(s => s.projects.find(w => w.id === projectId))

  useEffect(() => {
    if (open && projectId) {
      setTab('general')
      loadProject()
      loadTasks()
      loadEnvironments()
    }
  }, [open, projectId])

  const loadProject = async () => {
    try {
      const p = await projectApi.get(projectId)
      setProjectCwd(p.cwd)
      setProjectResolvedCwd(p.resolved_cwd)
      setProjectColor(p.color ?? null)
    } catch {
      setProjectCwd(null)
      setProjectResolvedCwd(null)
      setProjectColor(null)
    }
  }

  useEffect(() => {
    if (open && projectId && environments.length > 0) {
      loadActiveEnvironment()
    }
  }, [open, projectId, environments])

  useEffect(() => {
    if (open && projectId) {
      loadEnvVars()
    }
  }, [open, projectId])

  const loadTasks = async () => {
    setLoadingTasks(true)
    try {
      const { tasksApi } = await import('@/lib/api')
      const items = await tasksApi.list(projectId)
      setTasks(items.map((t: any) => ({
        name: t.name,
        script: t.script,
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
      const items = await environmentApi.list(projectId)
      setEnvironments(items)
    } catch {
      setEnvironments([])
    } finally {
      setLoadingEnvironments(false)
    }
  }

  const loadActiveEnvironment = () => {
    const activeEnvId = currentProject?.activeEnvironmentId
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
      const items = await envApi.list(projectId)
      setEnvVars(items)
    } catch {
      setEnvVars([])
    } finally {
      setLoadingEnv(false)
    }
  }

  const addTask = async (task: TaskDef) => {
    const { tasksApi } = await import('@/lib/api')
    await tasksApi.add(projectId, task.name, task.script, task.description, task.depends, task.schedule)
    await loadTasks()
  }

  const removeTask = async (idx: number) => {
    const task = tasks[idx]
    try {
      const { tasksApi } = await import('@/lib/api')
      await tasksApi.remove(projectId, task.name)
      setTasks(tasks.filter((_, i) => i !== idx))
    } catch (e) {
      console.error('Failed to remove task:', e)
    }
  }

  const saveTask = async (idx: number, task: TaskDef) => {
    if (!task.name.trim() || !task.script.trim()) return
    const previous = tasks[idx]
    const { tasksApi } = await import('@/lib/api')
    await tasksApi.add(projectId, task.name, task.script, task.description, task.depends, task.schedule)
    if (previous && previous.name !== task.name) await tasksApi.remove(projectId, previous.name)
    await loadTasks()
  }

  const runTask = async (name: string) => {
    const { tasksApi } = await import('@/lib/api')
    await tasksApi.run(projectId, name)
  }

  const addEnvironment = async (name: string) => {
    try {
      const { environmentApi } = await import('@/lib/api')
      await environmentApi.create(projectId, name)
      loadEnvironments()
    } catch (e) {
      console.error('Failed to add environment:', e)
    }
  }

  const deleteEnvironment = async (id: number) => {
    try {
      const { environmentApi } = await import('@/lib/api')
      await environmentApi.delete(id)
      if (currentProject?.activeEnvironmentId === id) {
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
      await environmentApi.setActive(projectId, id)
      const env = environments.find(e => e.id === id)
      if (env) setSelectedEnvName(env.name)
      invalidateQueries({ queryKey: ['projects'] })
    } catch (e) {
      console.error('Failed to set active environment:', e)
    }
  }

  const addEnvVar = async (key: string, value: string, environments: string[]) => {
    try {
      const { envApi } = await import('@/lib/api')
      await Promise.all(environments.map(environment => envApi.set(projectId, key, value, environment)))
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
      await envApi.remove(projectId, v.key, v.environment)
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
        await envApi.remove(projectId, previous.key, previous.environment)
      }
      await envApi.set(projectId, v.key, v.value, v.environment)
      await loadEnvVars()
    } catch (e) {
      console.error('Failed to save env var:', e)
    }
  }

  const isMobile = useIsMobile()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'w-full h-[calc(var(--app-vh)_-_1rem)] overflow-hidden flex p-0 gap-0 bg-secondary',
          // Direction comes from the app breakpoint, not a `sm:` variant: the
          // popup base sets `flex-col`, so a media override of the same
          // property would depend on utility emit order to win.
          isMobile
            ? 'flex-col !top-0 !left-0 !h-[var(--app-vh)] !w-[var(--app-vw)] !max-w-none !translate-x-0 !translate-y-0 !rounded-none'
            : 'flex-row sm:max-w-6xl sm:h-[calc(60vh/var(--app-zoom))]',
        )}
      >
        <DialogTitle className="sr-only">Project Settings — {projectName}</DialogTitle>
        <div className={cn('flex min-h-0 shrink-0 flex-col bg-background', !isMobile && 'w-60 border-r border-border')}>
          <div className={cn(
            'flex items-center border-b border-border py-3 pl-3 pr-10',
            !isMobile && 'sm:py-4 sm:pr-3',
          )}>
            {/* The mobile dialog is edge-to-edge, so it passes under the native
                window buttons; reserve their area with the shared spacer. */}
            {isMobile && <TrafficLights />}
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold text-foreground truncate">{projectName}</h2>
              <span className="text-[10px] text-muted-foreground">Project Settings</span>
            </div>
          </div>
          <nav className={cn(
            'flex min-h-0 gap-1 scrollbar-none',
            isMobile ? 'flex-row overflow-x-auto overscroll-x-contain p-1 touch-pan-x' : 'flex-1 flex-col overflow-y-auto px-1',
          )}>
          {settingsNav.map(item => (
            <button
              key={item.value}
              onClick={() => setTab(item.value)}
              className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-left text-xs transition-colors cursor-pointer ${tab === item.value
                ? 'text-foreground font-medium'
                : 'text-muted-foreground hover:text-foreground'
                }`}
            >
              {item.label}
            </button>
          ))}
          </nav>
        </div>
        <div className="min-h-0 flex-1 overflow-auto scrollbar-none">
          {tab === 'general' && (
            <>
              <AppearanceTab projectId={projectId} currentColor={projectColor} onColorChange={setProjectColor} />
              <DirectoryTab projectId={projectId} currentCwd={projectCwd} resolvedCwd={projectResolvedCwd} onResolvedCwdChange={setProjectResolvedCwd} />
            </>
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
              activeEnvironmentId={currentProject?.activeEnvironmentId ?? null}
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
                <p className="text-xs text-muted-foreground p-2">Create an environment first.</p>
              )
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
