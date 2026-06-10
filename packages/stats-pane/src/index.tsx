import { useState, useEffect, useCallback } from 'react'
import { paneRegistry, type PaneComponentProps } from '@maal/pane'
import './styles.css'

let addonApi: {
  runPaneCommand: (paneUuid: string, command: string, params?: string) => Promise<unknown>
} = { runPaneCommand: async () => null }

export function setAddonApi(api: typeof addonApi) {
  addonApi = api
}

interface CpuStats { usage: number; cores: number; model: string }
interface MemoryStats { total: number; used: number; free: number; usage: number }
interface DiskStats { total: number; used: number; free: number; usage: number; mount: string }
interface NetworkStats { bytes_sent: number; bytes_recv: number }
interface LoadStats { one: number; five: number; fifteen: number }

interface SystemStats {
  cpu?: CpuStats
  memory?: MemoryStats
  disk?: DiskStats
  network?: NetworkStats
  uptime?: number
  load?: LoadStats
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i]
}

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${mins}m`
  return `${mins}m`
}

function StatBar({ label, value, max, color = 'bg-primary' }: { label: string; value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.min((value / max) * 100, 100) : 0
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span>{Math.round(pct)}%</span>
      </div>
      <div className="h-1.5 bg-muted rounded-full overflow-hidden">
        <div className={`h-full ${color} rounded-full transition-all`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

export function StatsPane({ paneUuid }: PaneComponentProps) {
  const [stats, setStats] = useState<SystemStats>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  console.log({ stats })

  const fetchStats = useCallback(async () => {
    try {
      const [cpuResult, memResult, diskResult, netResult, uptimeResult, loadResult] = await Promise.allSettled([
        addonApi.runPaneCommand(paneUuid, 'cpu'),
        addonApi.runPaneCommand(paneUuid, 'memory'),
        addonApi.runPaneCommand(paneUuid, 'disk'),
        addonApi.runPaneCommand(paneUuid, 'network'),
        addonApi.runPaneCommand(paneUuid, 'uptime'),
        addonApi.runPaneCommand(paneUuid, 'load'),
      ])

      const newStats: SystemStats = {}

      if (cpuResult.status === 'fulfilled' && cpuResult.value) {
        const r = cpuResult.value as { success: boolean; data: CpuStats }
        if (r.success && r.data) newStats.cpu = r.data
      }

      if (memResult.status === 'fulfilled' && memResult.value) {
        const r = memResult.value as { success: boolean; data: MemoryStats }
        if (r.success && r.data) newStats.memory = r.data
      }

      if (diskResult.status === 'fulfilled' && diskResult.value) {
        const r = diskResult.value as { success: boolean; data: DiskStats }
        if (r.success && r.data) newStats.disk = r.data
      }

      if (netResult.status === 'fulfilled' && netResult.value) {
        const r = netResult.value as { success: boolean; data: NetworkStats }
        if (r.success && r.data) newStats.network = r.data
      }

      if (uptimeResult.status === 'fulfilled' && uptimeResult.value) {
        const r = uptimeResult.value as { success: boolean; data: { seconds: number } }
        if (r.success && r.data) newStats.uptime = r.data.seconds
      }

      if (loadResult.status === 'fulfilled' && loadResult.value) {
        const r = loadResult.value as { success: boolean; data: LoadStats }
        if (r.success && r.data) newStats.load = r.data
      }

      setStats(newStats)
      setLoading(false)
      setError(null)
    } catch (e) {
      setError(String(e))
      setLoading(false)
    }
  }, [paneUuid])

  useEffect(() => {
    fetchStats()
    const interval = setInterval(fetchStats, 2000)
    return () => clearInterval(interval)
  }, [fetchStats])

  if (loading) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-card text-primary rounded-lg border border-border text-sm">
        <span className="text-muted-foreground">Loading stats...</span>
      </div>
    )
  }

  if (error) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-card text-primary rounded-lg border border-border text-sm">
        <div className="flex flex-col items-center gap-2 text-destructive">
          <span>Error</span>
          <span className="text-xs text-muted-foreground">{error}</span>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full h-full flex flex-col bg-card text-primary rounded-lg border border-border p-3 overflow-auto text-sm">
      <div className="flex items-center justify-between mb-3">
        <span className="font-medium">System Stats</span>
        <span className="text-xs text-muted-foreground">#{paneUuid}</span>
      </div>

      <div className="flex flex-col gap-4 flex-1">
        {stats.cpu && (
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>CPU</span>
              <span>{stats.cpu.cores} cores</span>
            </div>
            <StatBar label="Usage" value={stats.cpu.usage} max={100} color="bg-blue-500" />
          </div>
        )}

        {stats.memory && (
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Memory</span>
              <span>{formatBytes(stats.memory.used)} / {formatBytes(stats.memory.total)}</span>
            </div>
            <StatBar label="Usage" value={stats.memory.used} max={stats.memory.total} color="bg-green-500" />
          </div>
        )}

        {stats.disk && (
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Disk {stats.disk.mount}</span>
              <span>{formatBytes(stats.disk.used)} / {formatBytes(stats.disk.total)}</span>
            </div>
            <StatBar label="Usage" value={stats.disk.used} max={stats.disk.total} color="bg-orange-500" />
          </div>
        )}

        {stats.network && (
          <div className="flex flex-col gap-1.5">
            <div className="text-xs text-muted-foreground mb-1">Network</div>
            <div className="flex gap-4 text-xs">
              <div>
                <span className="text-muted-foreground">↑ </span>
                <span>{formatBytes(stats.network.bytes_sent)}</span>
              </div>
              <div>
                <span className="text-muted-foreground">↓ </span>
                <span>{formatBytes(stats.network.bytes_recv)}</span>
              </div>
            </div>
          </div>
        )}

        {stats.uptime !== undefined && (
          <div className="flex justify-between text-xs">
            <span className="text-muted-foreground">Uptime</span>
            <span>{formatUptime(stats.uptime)}</span>
          </div>
        )}

        {stats.load && (
          <div className="flex flex-col gap-1">
            <div className="text-xs text-muted-foreground">Load Average</div>
            <div className="flex gap-3 text-xs">
              <span>1m: {stats.load.one?.toFixed(2)}</span>
              <span>5m: {stats.load.five?.toFixed(2)}</span>
              <span>15m: {stats.load.fifteen?.toFixed(2)}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export function registerStatsPane(): void {
  paneRegistry.register({
    kind: 'stats',
    title: 'Stats',
    icon: () => (
      <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="12" width="4" height="9" />
        <rect x="10" y="7" width="4" height="14" />
        <rect x="17" y="3" width="4" height="18" />
      </svg>
    ),
    component: StatsPane,
    contextMenuActions: (paneUuid) => [
      {
        label: 'Refresh',
        action: () => {
          window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId: paneUuid, action: 'refresh' } }))
        }
      },
    ],
    registerKeyboardShortcuts() {
      return [
        {
          key: 's',
          meta: true,
          description: 'New Stats pane',
          action: () => {
            window.dispatchEvent(new CustomEvent('pane:new-tile', { detail: { kind: 'stats' } }))
          },
        },
      ]
    },
  })
}
