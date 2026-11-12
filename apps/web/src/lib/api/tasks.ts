import { apiFetch, apiPost, apiDelete } from '../api-client'
import type { Task, TaskMeta, TaskRun, RunTaskResponse, TaskSchedule } from './types'

export const tasksApi = {
  list: async (projectId: number) => {
    const res = await apiFetch<{ data: { items: TaskMeta[] } }>(`/api/task?pid=${projectId}`)
    return res.data.items
  },

  getOutput: async (projectId: number, name: string) => {
    const res = await apiFetch<{ data: string }>(`/api/task/${encodeURIComponent(name)}/output?pid=${projectId}`)
    return res.data
  },

  add: async (projectId: number, name: string, script: string, description?: string, depends?: string[], schedule?: TaskSchedule) => {
    const res = await apiPost<{ data: Task }>('/api/task', {
      project_id: projectId, name, script, description, depends: depends ?? [], schedule: schedule ?? { type: 'manual' },
    })
    return res.data
  },

  listRuns: async (projectId: number) => {
    const res = await apiFetch<{ data: { items: TaskRun[] } }>(`/api/task/runs?pid=${projectId}`)
    return res.data.items
  },

  getRun: async (runId: number) => {
    const res = await apiFetch<{ data: TaskRun }>(`/api/task/run/${runId}`)
    return res.data
  },

  run: async (projectId: number, name: string) => {
    const res = await apiPost<{ data: RunTaskResponse }>(`/api/task/run?pid=${projectId}&name=${encodeURIComponent(name)}`, { user_id: '' })
    return { exitCode: res.data.exit_code, output: res.data.output, runId: res.data.run_id }
  },

  remove: async (projectId: number, name: string) =>
    apiDelete(`/api/task?pid=${projectId}&name=${encodeURIComponent(name)}`),
}
