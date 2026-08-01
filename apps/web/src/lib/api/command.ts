import { apiPost, isCommandReadOnly } from '../api-client'
import { useConnectionStore } from '@/store/connection-store'

export const commandApi = {
  run: async (command: string, opts?: { addon?: string; pane?: string; params?: string; paneId?: number }) => {
    const addonId = opts?.addon ?? ''
    const { canEdit } = useConnectionStore.getState()
    if (!canEdit && !(await isCommandReadOnly(addonId, command))) {
      throw new Error('Viewer users cannot run commands')
    }
    const workspaceId = useConnectionStore.getState().activeWorkspace?.workspaceId ?? null
    const res = await apiPost<{ data: { is_final: boolean; result: string; error: string } }>(
      `/api/addon/${addonId}/commands/${command}`,
      { params: opts?.params ?? '', pane: opts?.pane ?? '', pane_id: opts?.paneId ?? null, workspace_id: workspaceId },
    )
    const result = res.data
    return {
      success: !result.error,
      data: (() => { try { return JSON.parse(result.result ?? '{}'); } catch { return {}; } })(),
      error: result.error || undefined,
    }
  },
}
