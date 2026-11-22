import { apiPost, getCurrentUserUuid } from '../api-client'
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
  let requestParams = opts?.params ?? JSON.stringify({ user_uuid: getCurrentUserUuid() })
  if (opts?.params) {
    try {
      const parsed = JSON.parse(opts.params) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        requestParams = JSON.stringify({
          ...(parsed as Record<string, unknown>),
          user_uuid: getCurrentUserUuid(),
        })
      }
    } catch {
      // Preserve non-JSON operation payloads for addons that use raw input.
    }
  }
  const res = await apiPost<{ data: { is_final: boolean; result: string; error: AddonError | null } }>(
    `/api/addon/${addon}/${kind}/${name}`,
    {
      params: requestParams,
      pane: opts?.pane ?? '',
      pane_id: opts?.paneId ?? null,
    },
  )
  const result = res.data
  return {
    success: !result.error,
    data: (() => {
      try {
        return JSON.parse(result.result ?? '{}')
      } catch {
        return {}
      }
    })(),
    error: result.error ?? undefined,
  }
}

export const queryApi = {
  run: (query: string, opts?: { addon?: string; pane?: string; params?: string; paneId?: number }) =>
    runOperation('queries', opts?.addon ?? '', query, opts),
}

export const mutationApi = {
  run: (mutation: string, opts?: { addon?: string; pane?: string; params?: string; paneId?: number }) =>
    runOperation('mutations', opts?.addon ?? '', mutation, opts),
}
