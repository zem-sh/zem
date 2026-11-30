import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from '@zem-sh/pane'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '@/lib/queries'
import { HugeiconsIcon } from '@hugeicons/react'
import { Cancel01Icon, CheckIcon, CheckmarkCircle01Icon, ClipboardIcon, Loading01Icon, PencilIcon, PlayIcon, PlusIcon, TrashIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverArrow, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ScrollFade } from '@/components/scroll-fade'
import { cn } from '@/lib/utils'
import { tasksApi, type TaskMeta, type TaskRun } from '@/lib/api'
import { emptyTask, TaskEditorDialog, type TaskDef } from '@/components/dialog/session-settings/tasks'

export function TaskStatusMenu({ sessionId }: { sessionId: number }) {
  const [tasks, setTasks] = useState<TaskMeta[]>([])
  const [menuOpen, setMenuOpen] = useState(false)
  const [tab, setTab] = useState('tasks')
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null)
  const [selectedRunDetails, setSelectedRunDetails] = useState<TaskRun | null>(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingTask, setEditingTask] = useState<TaskDef>(emptyTask)
  const [originalTaskName, setOriginalTaskName] = useState<string | null>(null)
  const [starting, setStarting] = useState<Set<string>>(() => new Set())
  const [runError, setRunError] = useState<string | null>(null)
  const [copiedOutput, setCopiedOutput] = useState(false)
  const outputRef = useRef<HTMLDivElement>(null)
  const followOutput = useRef(true)
  const queryClient = useQueryClient()
  const { data: runs = [], refetch: refetchRuns } = useQuery({
    queryKey: queryKeys.taskRuns(sessionId),
    queryFn: () => tasksApi.listRuns(sessionId),
    // Run status changes arrive via the /ws/events socket; the only remaining
    // poll is streaming output while a run dialog is open on a running task.
    refetchInterval: query => {
      if (selectedRunId === null) return false
      const run = (query.state.data ?? []).find(r => r.id === selectedRunId) ?? selectedRunDetails
      return run?.status === 'running' ? 1000 : false
    },
  })
  const selectedRun = runs.find(run => run.id === selectedRunId) ?? selectedRunDetails
  const activeRuns = runs.filter(run => run.status === 'running')

  useEffect(() => {
    if (!selectedRun) return
    const output = outputRef.current
    if (output && followOutput.current) output.scrollTop = output.scrollHeight
  }, [selectedRun?.id, selectedRun?.output])

  useEffect(() => {
    followOutput.current = true
  }, [selectedRunId])

  const copyOutput = async () => {
    if (!selectedRun) return
    try {
      await navigator.clipboard.writeText(selectedRun.output)
      setCopiedOutput(true)
      window.setTimeout(() => setCopiedOutput(false), 1500)
    } catch {
      setCopiedOutput(false)
    }
  }

  const loadTasks = useCallback(async () => {
    try {
      setTasks(await tasksApi.list(sessionId))
    } catch {
      setTasks([])
    }
  }, [sessionId])

  useEffect(() => { void loadTasks() }, [loadTasks])

  useEffect(() => {
    const handleOpenRun = (event: Event) => {
      const detail = (event as CustomEvent<{ sessionId?: number; runId?: number }>).detail
      if (detail?.sessionId !== sessionId || detail.runId == null) return
      setSelectedRunDetails(null)
      setSelectedRunId(detail.runId)
      void refetchRuns()
      void tasksApi.getRun(detail.runId).then(setSelectedRunDetails).catch(() => { })
    }
    window.addEventListener('task:open-run', handleOpenRun)
    return () => window.removeEventListener('task:open-run', handleOpenRun)
  }, [sessionId, refetchRuns])

  const runTask = async (task: TaskMeta) => {
    if (starting.has(task.name) || activeRuns.some(run => run.task_name === task.name)) return
    setRunError(null)
    setStarting(current => new Set(current).add(task.name))
    try {
      await tasksApi.run(sessionId, task.name)
      await refetchRuns()
    } catch (error) {
      setRunError(`${task.name}: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setStarting(current => {
        const next = new Set(current)
        next.delete(task.name)
        return next
      })
    }
  }

  const openTaskEditor = (task?: TaskMeta) => {
    setEditingTask(task ? {
      name: task.name,
      script: task.script,
      description: task.description,
      depends: task.depends,
      schedule: task.schedule,
    } : emptyTask)
    setOriginalTaskName(task?.name ?? null)
    setEditorOpen(true)
    setMenuOpen(false)
  }

  const saveTask = async (task: TaskDef) => {
    await tasksApi.add(sessionId, task.name, task.script, task.description, task.depends, task.schedule)
    if (originalTaskName && originalTaskName !== task.name) {
      await tasksApi.remove(sessionId, originalTaskName)
    }
    await loadTasks()
  }

  const clearHistory = async () => {
    await tasksApi.clearRuns(sessionId)
    setSelectedRunDetails(null)
    setSelectedRunId(null)
    await refetchRuns()
  }

  return (
    <>
      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverTrigger className="inline-flex h-5 shrink-0 items-center gap-1 rounded px-1 text-xs leading-none text-muted-foreground transition-colors hover:bg-accent/20 hover:text-foreground">
          {activeRuns.length > 0 ? <HugeiconsIcon icon={Loading01Icon} className="size-3.5 animate-spin" /> : <HugeiconsIcon icon={CheckmarkCircle01Icon} className="size-3.5" />}
          <span>Tasks</span>
        </PopoverTrigger>
        <PopoverContent side="top" align="center" sideOffset={10} className="flex h-64 w-72 flex-col gap-0 p-0">
          <PopoverArrow className="top-auto -bottom-2 border-t-0 border-r border-b" />
          <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col gap-0">
            <PopoverHeader className="flex-row items-center justify-between bg-background p-2">
              <div className="min-w-0">
                <PopoverTitle>Session Tasks</PopoverTitle>
                <p className="mt-0.5 text-[10px] text-muted-foreground">{tasks.length} task{tasks.length === 1 ? '' : 's'} · {activeRuns.length} running</p>
              </div>
              <TabsList className="h-7 w-32 shrink-0 p-0.5">
                <TabsTrigger value="tasks" className="text-[10px]">Tasks</TabsTrigger>
                <TabsTrigger value="history" className="text-[10px]">History</TabsTrigger>
              </TabsList>
            </PopoverHeader>

            <TabsContent value="tasks" className="relative flex min-h-0 flex-1 flex-col">
              <ScrollFade className="space-y-0.5 p-1.5 pb-12">
                {tasks.length === 0 ? (
                  <div className="flex h-20 items-center justify-center text-sm text-muted-foreground">No tasks configured</div>
                ) : tasks.map(task => {
                  const activeRun = activeRuns.find(run => run.task_name === task.name)
                  const running = starting.has(task.name) || activeRun !== undefined
                  return <div key={task.name} className="group flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-accent/50">
                    {activeRun ? (
                      <button type="button" onClick={() => setSelectedRunId(activeRun.id)} className="min-w-0 flex-1 text-left" title="View live output">
                        <p className="truncate text-sm font-medium text-foreground">{task.name}</p>
                        <p className="truncate font-mono text-[10px] text-muted-foreground">{task.script.split('\n')[0]}</p>
                      </button>
                    ) : (
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">{task.name}</p>
                        <p className="truncate font-mono text-[10px] text-muted-foreground">{task.script.split('\n')[0]}</p>
                      </div>
                    )}
                    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <button type="button" onClick={() => openTaskEditor(task)} className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/10 hover:text-foreground" aria-label={`Edit ${task.name}`} title="Edit task">
                        <HugeiconsIcon icon={PencilIcon} className="size-3.5" />
                      </button>
                      {running ? (
                        <button
                          type="button"
                          onClick={() => {
                            const run = activeRuns.find(item => item.task_name === task.name)
                            if (run) setSelectedRunId(run.id)
                          }}
                          className="flex size-6 items-center justify-center rounded-md text-primary hover:bg-foreground/10"
                          aria-label={`View output for ${task.name}`}
                          title="View live output"
                        >
                          <HugeiconsIcon icon={Loading01Icon} className="size-3.5 animate-spin" />
                        </button>
                      ) : (
                        <button type="button" onClick={() => void runTask(task)} className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/10 hover:text-foreground" aria-label={`Run ${task.name}`} title="Run task">
                          <HugeiconsIcon icon={PlayIcon} className="size-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                })}
                {runError && <div role="alert" className="px-2 py-1 text-[10px] text-destructive">{runError}</div>}
              </ScrollFade>
              <Button
                variant="outline"
                size="icon-lg"
                className="absolute bottom-2 right-2 z-10 size-9 rounded-full shadow-md"
                onClick={() => openTaskEditor()}
                aria-label="Add task"
                title="Add task"
              >
                <HugeiconsIcon icon={PlusIcon} className="size-4" />
              </Button>
            </TabsContent>

            <TabsContent value="history" className="relative min-h-0 flex-1">
              <ScrollFade className="h-full space-y-0.5 p-1.5 pb-12">
                {runs.length === 0 ? <div className="flex h-20 items-center justify-center text-sm text-muted-foreground">No task history</div> : runs.map(run => (
                  <button key={run.id} type="button" onClick={() => { setSelectedRunDetails(null); setSelectedRunId(run.id) }} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-accent/50">
                    {run.status === 'running' ? <HugeiconsIcon icon={Loading01Icon} className="size-3.5 shrink-0 animate-spin text-primary" /> : run.status === 'success' ? <HugeiconsIcon icon={CheckIcon} className="size-3.5 shrink-0 text-emerald-800 dark:text-emerald-400" /> : <HugeiconsIcon icon={Cancel01Icon} className="size-3.5 shrink-0 text-destructive" />}
                    <span className="min-w-0 flex-1 truncate text-sm text-foreground">{run.task_name}</span>
                    <span className={cn('shrink-0 text-[10px]', run.status === 'running' ? 'text-primary' : 'text-muted-foreground')}>
                      {run.status === 'running' ? 'Running' : new Date(run.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </button>
                ))}
              </ScrollFade>
              {runs.length > 0 && (
                <Button
                  variant="outline"
                  size="icon-lg"
                  className="absolute bottom-2 right-2 z-10 size-9 rounded-full shadow-md"
                  onClick={() => void clearHistory()}
                  disabled={activeRuns.length > 0}
                  aria-label="Clear history"
                  title={activeRuns.length > 0 ? 'Wait for running tasks to finish' : 'Clear history'}
                >
                  <HugeiconsIcon icon={TrashIcon} className="size-4" />
                </Button>
              )}
            </TabsContent>
          </Tabs>
        </PopoverContent>
      </Popover>

      <Dialog open={selectedRunId !== null} onOpenChange={open => { if (!open) { setSelectedRunId(null); setSelectedRunDetails(null) } }}>
        <DialogContent className="sm:max-w-4xl gap-0 overflow-hidden border border-border p-0" style={{ backgroundColor: 'var(--secondary)' }}>
          <DialogTitle className="sr-only">{selectedRun?.task_name ?? 'Task run'}</DialogTitle>
          <DialogDescription className="sr-only">Task output and run status</DialogDescription>
          <div className="flex items-center justify-between gap-3 border-b border-border p-4 pr-12" style={{ backgroundColor: 'var(--secondary)' }}>
            <div className="flex min-w-0 items-center gap-2">
              <p className="truncate text-sm font-medium">
                {selectedRun?.task_name ?? 'Loading task run'}
                <span className="font-normal text-muted-foreground px-2">Bash task output</span>
              </p>
            </div>
          </div>

          <div className="relative overflow-hidden">
            <Button
              variant="outline"
              size="icon-sm"
              className="absolute bottom-2 right-2 z-10"
              onClick={() => void copyOutput()}
              disabled={!selectedRun?.output}
              aria-label="Copy output"
              title={copiedOutput ? 'Copied' : 'Copy output'}
            >
              {copiedOutput ? <HugeiconsIcon icon={CheckIcon} className="size-3.5" /> : <HugeiconsIcon icon={ClipboardIcon} className="size-3.5" />}
            </Button>
            <div
              ref={outputRef}
              onScroll={event => {
                const element = event.currentTarget
                followOutput.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48
              }}
              className="h-[min(calc(52vh/var(--app-zoom)),480px)] min-h-48 overflow-auto px-2 py-1 pr-12 font-mono text-[11px] leading-5 text-[#d4d4d8] scrollbar-thin"
              style={{ backgroundColor: '#0b0d10' }}
            >
              {selectedRun?.output ? (
                <pre className="m-0 whitespace-pre-wrap break-words font-mono">{selectedRun.output}{selectedRun.status === 'running' && <span className="animate-pulse text-emerald-400">▍</span>}</pre>
              ) : (
                <div className="flex items-center gap-2 py-1 text-[#a1a1aa]">
                  {selectedRun?.status === 'running' && <Icon
                                                          icon={Loading01Icon}
                                                          size="sm"
                                                          className="animate-spin"
                                                        />}
                  <span>{selectedRun?.status === 'running' ? 'Waiting for script output…' : 'No output captured.'}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-border px-3 py-1 text-[10px] text-muted-foreground" style={{ backgroundColor: 'var(--secondary)' }}>
            <span className="flex items-center gap-1.5">
              <span className={cn('size-1.5 rounded-full', selectedRun?.status === 'running' ? 'animate-pulse bg-blue-600 dark:bg-blue-400' : selectedRun?.status === 'success' ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-red-600 dark:bg-red-400')} />
              {selectedRun?.status === 'running' ? 'Running' : selectedRun?.status === 'success' ? 'Completed successfully' : selectedRun ? 'Failed' : 'Loading run'}
            </span>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {selectedRun && <>
                <span>Run <span className="font-mono text-foreground">#{selectedRun.id}</span></span>
                <span>Started <span className="text-foreground">{new Date(selectedRun.started_at).toLocaleString()}</span></span>
                {selectedRun.exit_code !== null && <span>Exit <span className={selectedRun.exit_code === 0 ? 'font-mono text-emerald-800 dark:text-emerald-400' : 'font-mono text-red-700 dark:text-red-400'}>{selectedRun.exit_code}</span></span>}
                {selectedRun.duration_secs !== null && <span>Duration <span className="font-mono text-foreground">{selectedRun.duration_secs.toFixed(2)}s</span></span>}
              </>}
              <span>{selectedRun?.output ? `${selectedRun.output.split('\n').length} lines` : '0 lines'}</span>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <TaskEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        initialTask={editingTask}
        onSave={saveTask}
      />

    </>
  )
}
