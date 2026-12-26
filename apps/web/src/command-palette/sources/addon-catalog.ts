// ─── Addon catalog ────────────────────────────────────────────────────────────
// The catalog lives in the react-query cache, not in component state: the
// palette unmounts when it closes, so a per-open effect used to refetch every
// addon manifest, action list and preset on each open. Now it is warmed while
// the app is idle, read from cache on open, and only refetched when its
// membership can actually have changed.

import { useEffect, useMemo } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRegisteredPanes } from '@zem-sh/pane'
import { addonApi, actionApi, presetApi } from '@/lib/api'
import { addonCache, type AddonOperationDef } from '@/store/addon-cache'

export interface PaletteAddonAction {
  addonId: string
  addonName: string
  id: string
  title: string
  description: string
  icon: string
  requiresWrite: boolean
  uiAction?: {
    type?: 'click' | 'select'
    command?: string
    current_value?: string
    options?: Array<{ value: string; label: string }>
  }
  location?: string
  executable?: boolean
}

export interface AddonCatalog {
  operations: AddonOperationDef[]
  commands: AddonOperationDef[]
  actions: PaletteAddonAction[]
  serverPresets: string[]
}

/** Membership changes rarely, and the events below invalidate it explicitly. */
const STALE_TIME = 300_000
/** Keep the catalog between opens instead of refetching on each one. */
const GC_TIME = 30 * 60_000

export const paletteCatalogKeys = {
  all: ['palette-catalog'] as const,
  operations: (paneKindsKey: string) => [...paletteCatalogKeys.all, 'operations', paneKindsKey] as const,
  commands: () => [...paletteCatalogKeys.all, 'commands'] as const,
  actions: () => [...paletteCatalogKeys.all, 'actions'] as const,
  serverPresets: () => [...paletteCatalogKeys.all, 'server-presets'] as const,
}

const safe = <T,>(promise: Promise<T>, fallback: T): Promise<T> => promise.catch(() => fallback)

/** Pane ids in a stable, comparable form. The registry hands out a fresh
 *  snapshot whenever a pane re-registers, so depending on the array itself
 *  would refetch the catalog for no reason. */
export function usePaneKindsKey(): string {
  const registeredPanes = useRegisteredPanes()
  return useMemo(() => registeredPanes.map((pane) => pane.id).join('|'), [registeredPanes])
}

function operationsOptions(paneKindsKey: string) {
  return {
    queryKey: paletteCatalogKeys.operations(paneKindsKey),
    queryFn: async (): Promise<AddonOperationDef[]> => {
      await addonCache.loadAll()
      const paneKinds = paneKindsKey ? paneKindsKey.split('|') : []
      const loaded = await Promise.all(
        paneKinds.map((paneKind) => addonCache.getOperationsForKind(paneKind)),
      )
      return Array.from(
        new Map(
          loaded
            .flat()
            .map((operation) => [
              `${operation.addonId}:${operation.scope}:${operation.pane ?? ''}:${operation.name}`,
              operation,
            ]),
        ).values(),
      )
    },
    staleTime: STALE_TIME,
    gcTime: GC_TIME,
  }
}

function commandOperationsOptions() {
  return {
    queryKey: paletteCatalogKeys.commands(),
    queryFn: async (): Promise<AddonOperationDef[]> => {
      await addonCache.loadAll()
      const [server, session] = await Promise.all([
        addonCache.getServerOperations(),
        addonCache.getSessionOperations(),
      ])
      return Array.from(
        new Map(
          [...server, ...session].map((operation) => [
            `${operation.addonId}:${operation.scope}:${operation.name}`,
            operation,
          ]),
        ).values(),
      )
    },
    staleTime: STALE_TIME,
    gcTime: GC_TIME,
  }
}

function actionsOptions() {
  return {
    queryKey: paletteCatalogKeys.actions(),
    queryFn: async (): Promise<PaletteAddonAction[]> => {
      // One failing endpoint must not hide the actions the others returned.
      const [rawActions, positions, installedAddons] = await Promise.all([
        safe(addonApi.getAllActions(), {} as Record<string, Array<Record<string, unknown>>>),
        safe(actionApi.getPositionsFlat(), []),
        safe(addonApi.listInstalled(), [] as Array<{ id: string; name: string }>),
      ])
      const positionMap = new Map(
        positions.map((position) => [`${position.addon_id}::${position.item_id}`, position]),
      )
      const addonNames = new Map(installedAddons.map((addon) => [addon.id, addon.name]))
      return Object.entries(rawActions).flatMap(([addonId, values]) =>
        values.map((action) => {
          const position = positionMap.get(`${addonId}::${action.id}`)
          return {
            addonId,
            addonName: addonNames.get(addonId) ?? addonId,
            id: action.id as string,
            title: position?.title || (action.id as string).replace(/[-_]/g, ' '),
            description: position?.description || 'Addon action',
            icon: position?.icon || '',
            requiresWrite: Boolean(action.requires_write),
            uiAction: action.ui_action as PaletteAddonAction['uiAction'],
            location: position?.location,
            executable: Boolean(action.executable),
          }
        }),
      )
    },
    staleTime: STALE_TIME,
    gcTime: GC_TIME,
  }
}

function serverPresetsOptions() {
  return {
    queryKey: paletteCatalogKeys.serverPresets(),
    queryFn: (): Promise<string[]> => presetApi.list(),
    staleTime: STALE_TIME,
    gcTime: GC_TIME,
  }
}

export function useAddonCatalog(paneKindsKey: string, enabled: boolean): AddonCatalog {
  const operations = useQuery({
    ...operationsOptions(paneKindsKey),
    enabled,
    placeholderData: keepPreviousData,
  })
  const commands = useQuery({
    ...commandOperationsOptions(),
    enabled,
    placeholderData: keepPreviousData,
  })
  const actions = useQuery({ ...actionsOptions(), enabled, placeholderData: keepPreviousData })
  const serverPresets = useQuery({
    ...serverPresetsOptions(),
    enabled,
    placeholderData: keepPreviousData,
  })

  const operationsData = operations.data
  const commandsData = commands.data
  const actionsData = actions.data
  const serverPresetsData = serverPresets.data

  return useMemo(
    () => ({
      operations: operationsData ?? [],
      commands: commandsData ?? [],
      actions: actionsData ?? [],
      serverPresets: serverPresetsData ?? [],
    }),
    [operationsData, commandsData, actionsData, serverPresetsData],
  )
}

/**
 * Rebuild the catalog only when its membership can change: addons
 * installed/updated/uninstalled, or action positions edited. Status updates
 * (`addon_action_updated`) arrive continuously and do not change the catalog,
 * so refreshing on them would keep the palette refetching in a loop.
 */
export function useAddonCatalogInvalidation(): void {
  const queryClient = useQueryClient()

  useEffect(() => {
    const refresh = () => {
      addonCache.invalidate()
      void queryClient.invalidateQueries({ queryKey: paletteCatalogKeys.all })
    }
    window.addEventListener('action_positions_changed', refresh)
    window.addEventListener('addon_list_changed', refresh)
    return () => {
      window.removeEventListener('action_positions_changed', refresh)
      window.removeEventListener('addon_list_changed', refresh)
    }
  }, [queryClient])
}

/** Warm the catalog while the app is idle, so the first open costs no network. */
export function useAddonCatalogPrefetch(paneKindsKey: string, enabled: boolean): void {
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!enabled) return
    const warm = () => {
      // prefetchQuery respects staleTime, so this is a no-op while fresh.
      void queryClient.prefetchQuery(operationsOptions(paneKindsKey))
      void queryClient.prefetchQuery(commandOperationsOptions())
      void queryClient.prefetchQuery(actionsOptions())
      void queryClient.prefetchQuery(serverPresetsOptions())
    }
    if (typeof requestIdleCallback === 'function') {
      const handle = requestIdleCallback(warm, { timeout: 5000 })
      return () => cancelIdleCallback(handle)
    }
    const handle = setTimeout(warm, 2000)
    return () => clearTimeout(handle)
  }, [queryClient, paneKindsKey, enabled])
}
