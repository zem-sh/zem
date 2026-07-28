import { apiFetch, apiPost, apiDelete } from '../api-client'
import type { Task, TaskMeta, RunTaskResponse } from './types'

export const tasksApi = {
  list: async (projectId: number) => {
    const res = await apiFetch<{ data: { items: TaskMeta[] } }>(`/api/task?pid=${projectId}`)
    return res.data.items
  },

  getOutput: async (projectId: number, name: string) => {
    const res = await apiFetch<{ data: string }>(`/api/task/${encodeURIComponent(name)}/output?pid=${projectId}`)
    return res.data
  },

  add: async (projectId: number, name: string, command: string, description?: string, depends?: string[]) => {
    const res = await apiPost<{ data: Task }>('/api/task', {
      project_id: projectId, name, command, description, depends: depends ?? [],
    })
    return res.data
  },

  run: async (projectId: number, name: string) => {
    const res = await apiPost<{ data: RunTaskResponse }>(`/api/task/run?pid=${projectId}&name=${encodeURIComponent(name)}`, { user_id: '' })
    return { exitCode: res.data.exit_code, output: res.data.output }
  },

  remove: async (projectId: number, name: string) =>
    apiDelete(`/api/task?pid=${projectId}&name=${encodeURIComponent(name)}`),
}
