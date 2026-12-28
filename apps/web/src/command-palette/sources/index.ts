// ─── Source composition ───────────────────────────────────────────────────────
// One hook per source, composed here. The order below is the order the groups
// render in for an empty query.

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api-client'
import { useConnectionStore } from '@/store/connection-store'
import type { PaletteDeps, PaletteSource } from '../types'
import { useActionsSource } from './actions'
import { useSettingsSource } from './settings'
import { useNavigationSource } from './navigation'
import { useSessionsSource } from './sessions'
import { usePanesSource } from './panes'
import { useAddonCatalog, usePaneKindsKey } from './addon-catalog'
import { useAddonStatusesSource } from './addon-statuses'
import { useAddonOperationsSource } from './addon-operations'
import { useAddonCommandsSource } from './addon-commands'
import { useLaunchPresetsSource } from './launch-presets'
import { useServerPresetsSource } from './server-presets'
import { useSessionToolsSource } from './session-tools'

export function usePaletteSources(deps: PaletteDeps): PaletteSource[] {
  const paneKindsKey = usePaneKindsKey()

  const hasServer = useConnectionStore((s) => s.activeServerId != null)
  const { operations, commands: addonCommands, statuses: addonStatuses, serverPresets } = useAddonCatalog(
    paneKindsKey,
    hasServer,
  )

  // Whether the current user has server-admin role — gates the "Admin settings" item.
  const { data: currentUser } = useQuery({
    queryKey: ['current-user'],
    queryFn: async () => {
      const res = await apiFetch<{ data: { role: string } }>('/api/user/info')
      return res.data
    },
    enabled: true,
    staleTime: 300_000,
  })
  const isAdmin = currentUser?.role === 'admin'

  const actions = useActionsSource(deps)
  const settings = useSettingsSource()
  const launchPresets = useLaunchPresetsSource()
  const addonStatusItems = useAddonStatusesSource(addonStatuses)
  const addonCommandItems = useAddonCommandsSource(addonCommands, currentUser?.role)
  const addonOperationItems = useAddonOperationsSource(operations, currentUser?.role)
  const sessionTools = useSessionToolsSource(deps)
  const serverPresetItems = useServerPresetsSource(serverPresets)
  const navigation = useNavigationSource(deps, isAdmin)
  const sessions = useSessionsSource()
  const panes = usePanesSource()

  return useMemo(() => {
    // No server connected: only local (server-independent) groups.
    if (!hasServer) {
      return [{ id: 'settings', label: 'Settings', order: 0, scopes: ['settings'], items: settings }]
    }

    const sources: PaletteSource[] = [
      { id: 'actions', label: 'Actions', order: 0, scopes: ['actions'], items: actions },
      { id: 'settings', label: 'Settings', order: 1, scopes: ['settings'], items: settings },
    ]
    const push = (id: string, label: string, scopes: string[], items: PaletteSource['items']) => {
      sources.push({ id, label, order: sources.length, scopes, items })
    }

    if (launchPresets.length > 0) push('launch-presets', 'Launch Presets', ['actions'], launchPresets)
    if (addonStatusItems.length > 0) push('addon-statuses', 'Addon Statuses', ['actions'], addonStatusItems)
    if (addonCommandItems.length > 0) {
      push('addon-commands', 'Add-on Commands', ['actions'], addonCommandItems)
    }
    if (addonOperationItems.length > 0) {
      push('addon-operations', 'Pane Operations', ['actions'], addonOperationItems)
    }
    push('session-tools', 'Session Tools', ['actions'], sessionTools)
    if (serverPresetItems.length > 0) {
      push('server-presets', 'Server Presets', ['actions'], serverPresetItems)
    }
    push('navigation', 'Navigation', ['actions'], navigation)
    if (sessions.length > 0) push('sessions', 'Sessions', ['sessions'], sessions)
    if (panes.length > 0) push('panes', 'Panes', ['panes'], panes)

    return sources
  }, [
    hasServer,
    actions,
    settings,
    launchPresets,
    addonStatusItems,
    addonCommandItems,
    addonOperationItems,
    sessionTools,
    serverPresetItems,
    navigation,
    sessions,
    panes,
  ])
}
