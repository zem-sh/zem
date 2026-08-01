import { register, setAddonApi as setTerminalAddonApi, setTokenProvider as setTerminalTokenProvider, setServerUrl as setTerminalServerUrl } from '@zem/terminal-pane'
import { register as registerExplorer, setServerUrl as setExplorerServerUrl, setWorkspaceId as setExplorerWorkspaceId } from '@zem/explorer-pane'
import { register as registerEmpty, setAddonApi as setEmptyAddonApi } from '@zem/empty-pane'
import { register as registerStats, setAddonApi as setStatsAddonApi } from '@zem/stats-pane'
import { register as registerVersionControl, setAddonApi as setVersionControlAddonApi } from '@zem/version-control-pane'
import { commandApi } from './api'
import { requestWsToken, onBaseUrlChange } from './api-client'
import { useConnectionStore } from '@/store/connection-store'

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

  // Inject addon API into panes
  // Commands are routed by addon ID (short key), not via pane-based fallback
  const addonApiImpl = {
    runPaneCommand: (paneKind: string, command: string, params?: string, paneId?: number) =>
      commandApi.run(command, { addon: paneKind, pane: paneKind, params, paneId }).then(r => r.data)
  }
  setTerminalAddonApi(addonApiImpl)
  setEmptyAddonApi(addonApiImpl)
  setStatsAddonApi(addonApiImpl)
  setVersionControlAddonApi(addonApiImpl)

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
