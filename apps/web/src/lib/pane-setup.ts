import { register, setAddonApi as setTerminalAddonApi, setTokenProvider as setTerminalTokenProvider, setServerUrl as setTerminalServerUrl } from '@zem/terminal-pane'
import { register as registerExplorer, setServerUrl as setExplorerServerUrl, setWorkspaceId as setExplorerWorkspaceId } from '@zem/explorer-pane'
import { register as registerEmpty, setAddonApi as setEmptyAddonApi } from '@zem/empty-pane'
import { register as registerStats, setAddonApi as setStatsAddonApi } from '@zem/stats-pane'
import { register as registerVersionControl, setAddonApi as setVersionControlAddonApi } from '@zem/version-control-pane'
import { register as registerNotes, setAddonApi as setNotesAddonApi } from '@zem/markdown-notes-pane'
import { queryApi, mutationApi } from './api'
import { requestWsToken, onBaseUrlChange } from './api-client'
import { useConnectionStore } from '@/store/connection-store'
import type { AddonError } from './api/types'

/**
 * Register all built-in pane types and wire up the addon API.
 * Call once at app boot.
 */
export function registerPanes(): void {
  register()
  registerExplorer()
  registerEmpty()
  registerStats()
  registerVersionControl()
  registerNotes()

  // Inject addon API into panes. Queries and mutations are distinct
  // self-explanatory endpoints (read-only vs mutating), routed by addon ID.
  const unwrap = (r: { success: boolean; data: unknown; error?: AddonError }) => {
    if (!r.success) throw new Error(r.error?.message ?? 'Addon operation failed')
    return r.data
  }
  const addonApiImpl = {
    runPaneQuery: (paneKind: string, query: string, params?: string, paneId?: number) =>
      queryApi.run(query, { addon: paneKind, pane: paneKind, params, paneId }).then(unwrap),
    runPaneMutation: (paneKind: string, mutation: string, params?: string, paneId?: number) =>
      mutationApi.run(mutation, { addon: paneKind, pane: paneKind, params, paneId }).then(unwrap),
  }
  setTerminalAddonApi(addonApiImpl)
  setEmptyAddonApi(addonApiImpl)
  setStatsAddonApi(addonApiImpl)
  setVersionControlAddonApi(addonApiImpl)
  setNotesAddonApi(addonApiImpl)

  // Set up token provider for terminal pane WebSocket connections
  setTerminalTokenProvider(async (kind: string, resourceId?: number) => {
    return requestWsToken({ kind: kind as any, resource_id: resourceId })
  })

  // Relay base URL changes to pane packages for WebSocket connections
  onBaseUrlChange(url => setTerminalServerUrl(url))
  onBaseUrlChange(url => setExplorerServerUrl(url))

  // Relay active workspace so panes can send workspace_id with addon commands
  // (the backend rejects commands from workspace viewers).
  const applyWorkspaceId = () => {
    setExplorerWorkspaceId(useConnectionStore.getState().activeWorkspace?.workspaceId ?? null)
  }
  applyWorkspaceId()
  useConnectionStore.subscribe(applyWorkspaceId)
}
