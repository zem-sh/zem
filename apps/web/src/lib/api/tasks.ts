import { apiFetch, apiPost, apiDelete } from '../api-client'
import type { Task, TaskExecutor, TaskMeta, TaskRun, RunTaskResponse, TaskSchedule } from './types'

export const tasksApi = {
  list: async (sessionId: number) => {
    const res = await apiFetch<{ data: { items: TaskMeta[] } }>(`/api/task?pid=${sessionId}`)
    return res.data.items
  },

  getOutput: async (sessionId: number, name: string) => {
    const res = await apiFetch<{ data: string }>(`/api/task/${encodeURIComponent(name)}/output?pid=${sessionId}`)
    return res.data
  },

  add: async (sessionId: number, name: string, script: string, description?: string, depends?: string[], schedule?: TaskSchedule, executor?: TaskExecutor) => {
    const res = await apiPost<{ data: Task }>('/api/task', {
      session_id: sessionId, name, script, description, depends: depends ?? [], schedule: schedule ?? { type: 'manual' }, executor,
    })
    return res.data
  },

  listRuns: async (sessionId: number) => {
    const res = await apiFetch<{ data: { items: TaskRun[] } }>(`/api/task/runs?pid=${sessionId}`)
    return res.data.items
  },

  getRun: async (runId: number) => {
    const res = await apiFetch<{ data: TaskRun }>(`/api/task/run/${runId}`)
    return res.data
  },

  run: async (sessionId: number, name: string) => {
    const res = await apiPost<{ data: RunTaskResponse }>(`/api/task/run?pid=${sessionId}&name=${encodeURIComponent(name)}`, { user_id: '' })
    return { exitCode: res.data.exit_code, output: res.data.output, runId: res.data.run_id }
  },

  cancel: async (sessionId: number, name: string) => {
    await apiPost(`/api/task/cancel?pid=${sessionId}&name=${encodeURIComponent(name)}`, {})
  },

  remove: async (sessionId: number, name: string) =>
    apiDelete(`/api/task?pid=${sessionId}&name=${encodeURIComponent(name)}`),

  clearRuns: async (sessionId: number) =>
    apiDelete(`/api/task/runs?pid=${sessionId}`),
}
