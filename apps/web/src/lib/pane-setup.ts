import { register, setAddonApi as setTerminalAddonApi, setTokenProvider as setTerminalTokenProvider, setServerUrl as setTerminalServerUrl } from '@zem/terminal-pane'
import { register as registerExplorer, setServerUrl as setExplorerServerUrl } from '@zem/explorer-pane'
import { register as registerEmpty, setAddonApi as setEmptyAddonApi } from '@zem/empty-pane'
import { register as registerStats, setAddonApi as setStatsAddonApi } from '@zem/stats-pane'
import { commandApi } from './api'
import { requestWsToken, onBaseUrlChange } from './api-client'

/**
 * Register all built-in pane types and wire up the addon API.
 * Call once at app boot.
 */
export function registerPanes(): void {
  register()
  registerExplorer()
  registerEmpty()
  registerStats()

  // Inject addon API into panes
  // Commands are routed by addon ID (short key), not via pane-based fallback
  const addonApiImpl = {
    runPaneCommand: (paneKind: string, command: string, params?: string) =>
      commandApi.run(command, { addon: paneKind, pane: paneKind, params }).then(r => r.data)
  }
  setTerminalAddonApi(addonApiImpl)
  setEmptyAddonApi(addonApiImpl)
  setStatsAddonApi(addonApiImpl)

  // Set up token provider for terminal pane WebSocket connections
  setTerminalTokenProvider(async (kind: string, resourceId?: number) => {
    return requestWsToken({ kind: kind as any, resource_id: resourceId })
  })

  // Relay base URL changes to pane packages for WebSocket connections
  onBaseUrlChange(url => setTerminalServerUrl(url))
  onBaseUrlChange(url => setExplorerServerUrl(url))
}
