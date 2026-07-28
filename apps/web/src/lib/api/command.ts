import { apiPost } from '../api-client'

export const commandApi = {
  run: async (command: string, opts?: { addon?: string; pane?: string; params?: string }) => {
    const res = await apiPost<{ data: { is_final: boolean; result: string; error: string } }>(
      `/api/addon/${opts?.addon ?? ''}/commands/${command}`,
      { params: opts?.params ?? '', pane: opts?.pane ?? '' },
    )
    const result = res.data
    return {
      success: !result.error,
      data: (() => { try { return JSON.parse(result.result ?? '{}'); } catch { return {}; } })(),
      error: result.error || undefined,
    }
  },
}
