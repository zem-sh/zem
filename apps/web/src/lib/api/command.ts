import { apiPost } from '../api-client'
import { useConnectionStore } from '@/store/connection-store'
import type { AddonError } from './types'

interface OperationResult {
  success: boolean
  data: unknown
  error?: AddonError
}

async function runOperation(
  kind: 'queries' | 'mutations',
  addon: string,
  name: string,
  opts?: { pane?: string; params?: string; paneId?: number },
): Promise<OperationResult> {
  const workspaceId = useConnectionStore.getState().activeWorkspace?.workspaceId ?? null
  const res = await apiPost<{ data: { is_final: boolean; result: string; error: AddonError | null } }>(
    `/api/addon/${addon}/${kind}/${name}`,
    { params: opts?.params ?? '', pane: opts?.pane ?? '', pane_id: opts?.paneId ?? null, workspace_id: workspaceId },
  )
  const result = res.data
  return {
    success: !result.error,
    data: (() => { try { return JSON.parse(result.result ?? '{}'); } catch { return {}; } })(),
    error: result.error ?? undefined,
  }
}

export const queryApi = {
  run: (query: string, opts?: { addon?: string; pane?: string; params?: string; paneId?: number }) => {
    return runOperation('queries', opts?.addon ?? '', query, opts)
  },
}

export const mutationApi = {
  run: (mutation: string, opts?: { addon?: string; pane?: string; params?: string; paneId?: number }) => {
    return runOperation('mutations', opts?.addon ?? '', mutation, opts)
  },
}
