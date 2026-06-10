import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  serverApi,
  workspaceApi,
  paneApi,
  sessionApi,
  miseApi,
} from './api'

// ─── Query Keys ───────────────────────────────────────────────────────────────

export const queryKeys = {
  servers: ['servers'] as const,
  serverStatus: () => [...queryKeys.servers, 'status'] as const,
  workspaces: (serverUuid: string) => ['workspaces', serverUuid] as const,
  panes: (workspaceUuid: string) => ['panes', workspaceUuid] as const,
  session: (serverUuid: string) => ['session', serverUuid] as const,
  miseEnv: (cwd?: string) => ['mise', 'env', cwd] as const,
  miseTools: (cwd?: string) => ['mise', 'tools', cwd] as const,
} as const

// ─── Server Queries ───────────────────────────────────────────────────────────

export function useServers() {
  return useQuery({
    queryKey: queryKeys.servers,
    queryFn: async () => {
      const servers = await serverApi.list()
      // Fetch status for each server
      try {
        const statusPromises = servers.map(async (s) => {
          try {
            const status = await serverApi.status(s.name)
            return { name: s.name, status: status.running ? 'connected' : 'disconnected' }
          } catch {
            return { name: s.name, status: 'unknown' }
          }
        })
        const statuses = await Promise.all(statusPromises)
        const statusMap = new Map(statuses.map(s => [s.name, s.status]))
        return servers.map(s => ({
          ...s,
          status: statusMap.get(s.name) || 'unknown'
        }))
      } catch {
        return servers.map(s => ({ ...s, status: 'unknown' }))
      }
    },
    staleTime: 30_000,
  })
}

export function useServerStatus() {
  return useQuery({
    queryKey: queryKeys.serverStatus(),
    queryFn: () => serverApi.status(),
    refetchInterval: 10_000,
  })
}

export function useAddServer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { name: string; host: string; port: number; isLocal: boolean }) =>
      serverApi.add(params.name, params.host, params.port, params.isLocal),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.servers })
    },
  })
}

export function useRemoveServer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (uuid: string) => serverApi.remove(uuid),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.servers })
    },
  })
}

export function useConnectServer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (uuid: string) => serverApi.connect(uuid),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.servers })
      qc.invalidateQueries({ queryKey: queryKeys.serverStatus() })
    },
  })
}

// ─── Workspace Queries ────────────────────────────────────────────────────────

export function useWorkspaces(serverUuid: string | undefined) {
  return useQuery({
    queryKey: queryKeys.workspaces(serverUuid ?? ''),
    queryFn: () => workspaceApi.list(serverUuid!),
    enabled: !!serverUuid,
    staleTime: 10_000,
  })
}

export function useCreateWorkspace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { serverUuid: string; name: string; cwd?: string; icon?: string }) =>
      workspaceApi.create(params.serverUuid, params.name, params.cwd, params.icon),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.workspaces(variables.serverUuid) })
    },
  })
}

export function useUpdateWorkspace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { uuid: string; name?: string; cwd?: string; icon?: string }) =>
      workspaceApi.update(params.uuid, params.name, params.cwd, params.icon),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workspaces'] })
    },
  })
}

export function useDeleteWorkspace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (uuid: string) => workspaceApi.delete(uuid),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workspaces'] })
    },
  })
}

// ─── Pane Queries ─────────────────────────────────────────────────────────────

export function usePanes(workspaceUuid: string | undefined) {
  return useQuery({
    queryKey: queryKeys.panes(workspaceUuid ?? ''),
    queryFn: () => paneApi.list(workspaceUuid!),
    enabled: !!workspaceUuid,
    staleTime: 10_000,
  })
}

export function useCreatePane() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: {
      workspace_uuid: string
      kind: string
      name: string
      cwd?: string
      icon?: string
      description?: string
      width: number
      height: number
      position: number
      tile_index: number
      pane_index: number
      extra?: string
    }) => paneApi.create(params),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.panes(variables.workspace_uuid) })
    },
  })
}

export function useUpdatePane() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: {
      uuid: string
      name?: string
      cwd?: string
      status?: string
      width?: number
      height?: number
      tile_index?: number
      pane_index?: number
      position?: number
    }) => paneApi.update(params.uuid, params),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['panes'] })
    },
  })
}

export function useDeletePane() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (uuid: string) => paneApi.delete(uuid),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['panes'] })
    },
  })
}

// ─── Session Queries ──────────────────────────────────────────────────────────

export function useSession(serverUuid: string | undefined) {
  return useQuery({
    queryKey: queryKeys.session(serverUuid ?? ''),
    queryFn: () => sessionApi.load(serverUuid!),
    enabled: !!serverUuid,
    staleTime: Infinity,
  })
}

export function useSaveSession() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { serverUuid: string; data: string }) =>
      sessionApi.save(params.serverUuid, params.data),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.session(variables.serverUuid) })
    },
  })
}

// ─── Mise Queries ─────────────────────────────────────────────────────────────

export function useMiseEnv(cwd?: string) {
  return useQuery({
    queryKey: queryKeys.miseEnv(cwd),
    queryFn: () => miseApi.resolveEnv(cwd),
    staleTime: 60_000,
  })
}

export function useMiseTools(cwd?: string) {
  return useQuery({
    queryKey: queryKeys.miseTools(cwd),
    queryFn: () => miseApi.tools(cwd),
    staleTime: 30_000,
  })
}

export function useInstallMiseTool() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { name: string; version?: string }) =>
      miseApi.install(params.name, params.version),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['mise', 'tools'] })
    },
  })
}

export function useUninstallMiseTool() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { name: string; version: string }) =>
      miseApi.uninstall(params.name, params.version),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['mise', 'tools'] })
    },
  })
}

export function useInstallMiseAll() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (cwd?: string) => miseApi.installAll(cwd),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['mise', 'tools'] })
    },
  })
}
