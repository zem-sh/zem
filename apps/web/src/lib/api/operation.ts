import { apiPost } from '../api-client'
import type { AddonError, AddonOperationTarget } from './types'

interface OperationResult {
  success: boolean
  data: unknown
  error?: AddonError
}

async function runOperation(
  kind: 'queries' | 'mutations',
  addon: string,
  name: string,
  opts: { target: AddonOperationTarget; params?: string },
): Promise<OperationResult> {
  const requestParams = opts.params ?? '{}'
  const res = await apiPost<{ data: { is_final: boolean; result: string; error: AddonError | null } }>(
    `/api/addon/${addon}/${kind}/${name}`,
    {
      params: requestParams,
      target: opts.target,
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
  run: (
    query: string,
    opts: { addon: string; target: AddonOperationTarget; params?: string },
  ) => runOperation('queries', opts.addon, query, opts),
}

export const mutationApi = {
  run: (
    mutation: string,
    opts: { addon: string; target: AddonOperationTarget; params?: string },
  ) => runOperation('mutations', opts.addon, mutation, opts),
}
