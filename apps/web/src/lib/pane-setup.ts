import { paneRegistry } from '@zem/pane'
import { registerTerminalPane, setAddonApi as setTerminalAddonApi, setTokenProvider as setTerminalTokenProvider } from '@zem/terminal-pane'
import { registerExplorerPane } from '@zem/explorer-pane'
import { registerEmptyPane, setAddonApi as setEmptyAddonApi } from '@zem/empty-pane'
import { registerStatsPane, setAddonApi as setStatsAddonApi } from '@zem/stats-pane'
import { commandApi } from './api'
import { requestWsToken } from './api-client'

/**
 * Register all built-in pane types and wire up the addon API.
 * Call once at app boot.
 */
export function registerPanes(): void {
  registerTerminalPane()
  registerExplorerPane()
  registerEmptyPane()
  registerStatsPane()

  // Inject addon API into panes
  const addonApiImpl = {
    runPaneCommand: (paneKind: string, command: string, params?: string) =>
      commandApi.run(command, { pane: paneKind, params }).then(r => r.data)
  }
  setTerminalAddonApi(addonApiImpl)
  setEmptyAddonApi(addonApiImpl)
  setStatsAddonApi(addonApiImpl)

  // Set up token provider for terminal pane WebSocket connections
  setTerminalTokenProvider(async (kind: string, resourceId?: number) => {
    return requestWsToken({ kind: kind as any, resource_id: resourceId })
  })
}
