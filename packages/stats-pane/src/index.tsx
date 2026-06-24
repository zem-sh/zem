import { useState, useEffect, useCallback, useRef } from 'react'
import { paneRegistry, type PaneComponentProps } from '@maal/pane'
import { StatsIcon } from './icons'
import { CpuCard, MemoryCard, GpuCard, DiskCard, NetworkCard, BatteryCard } from './cards'
import { ProcessesTable } from './processes-table'
import type { SystemStats, LiveLinePoint, NetHistoryPoint, ProcessInfo } from './types'
import './styles.css'

let addonApi: {
  runPaneCommand: (paneId: number, command: string, params?: string) => Promise<unknown>
} = { runPaneCommand: async () => null }

export function setAddonApi(api: typeof addonApi) {
  addonApi = api
}

export function StatsPane({ paneId }: PaneComponentProps) {
  const [stats, setStats] = useState<SystemStats>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const cpuHistoryRef = useRef<LiveLinePoint[]>([])
  const [cpuHistory, setCpuHistory] = useState<LiveLinePoint[]>([])
  const gpuHistoryRef = useRef<LiveLinePoint[]>([])
  const [gpuHistory, setGpuHistory] = useState<LiveLinePoint[]>([])
  const memHistoryRef = useRef<LiveLinePoint[]>([])
  const [memHistory, setMemHistory] = useState<LiveLinePoint[]>([])
  const netHistoryRef = useRef<NetHistoryPoint[]>([])
  const [netHistory, setNetHistory] = useState<NetHistoryPoint[]>([])
  const [processes, setProcesses] = useState<ProcessInfo[]>([])

  const fetchStats = useCallback(async () => {
    try {
      const result = await addonApi.runPaneCommand(paneId, 'get_stats')
      if (result) {
        const r = result as { success: boolean; data: SystemStats }
        if (r.success && r.data) {
          const newStats: SystemStats = {}

          if (r.data.cpu) {
            newStats.cpu = r.data.cpu
            const now = Date.now() / 1000
            cpuHistoryRef.current.push({ time: now, value: r.data.cpu.usage })
            if (cpuHistoryRef.current.length > 60) cpuHistoryRef.current.shift()
            setCpuHistory([...cpuHistoryRef.current])
          }

          if (r.data.memory) {
            newStats.memory = r.data.memory
            const now = Date.now() / 1000
            memHistoryRef.current.push({ time: now, value: r.data.memory.usage })
            if (memHistoryRef.current.length > 60) memHistoryRef.current.shift()
            setMemHistory([...memHistoryRef.current])
          }

          if (r.data.disk) newStats.disk = r.data.disk

          if (r.data.network) {
            newStats.network = r.data.network
            const now = Date.now() / 1000
            netHistoryRef.current.push({
              time: now,
              sent: r.data.network.bytes_sent,
              recv: r.data.network.bytes_recv
            })
            if (netHistoryRef.current.length > 60) netHistoryRef.current.shift()
            setNetHistory([...netHistoryRef.current])
          }

          if (r.data.uptime) newStats.uptime = r.data.uptime
          if (r.data.load) newStats.load = r.data.load

          if (r.data.gpu) {
            newStats.gpu = r.data.gpu
            const now = Date.now() / 1000
            gpuHistoryRef.current.push({ time: now, value: r.data.gpu.utilization ?? 0 })
            if (gpuHistoryRef.current.length > 60) gpuHistoryRef.current.shift()
            setGpuHistory([...gpuHistoryRef.current])
          }

          if (r.data.battery) newStats.battery = r.data.battery

          setStats(newStats)
          setLoading(false)
          setError(null)
        }
      }
    } catch (e) {
      setError(String(e))
      setLoading(false)
    }
  }, [paneId])

  const fetchProcesses = useCallback(async () => {
    try {
      const result = await addonApi.runPaneCommand(paneId, 'get_processes')
      if (result) {
        const r = result as { success: boolean; data: ProcessInfo[] }
        if (r.success && r.data) {
          setProcesses(r.data)
        }
      }
    } catch (e) {
      console.error('Failed to fetch processes:', e)
    }
  }, [paneId])

  useEffect(() => {
    fetchStats()
    fetchProcesses()
    const statsInterval = setInterval(fetchStats, 5000)
    const processInterval = setInterval(fetchProcesses, 10000)
    return () => {
      clearInterval(statsInterval)
      clearInterval(processInterval)
    }
  }, [fetchStats, fetchProcesses])

  if (loading) {
    return (
      <div className="w-full h-full flex items-center justify-center gap-2 text-muted-foreground text-sm font-mono">
        <div className="w-4 h-4 border-2 border-border border-t-primary rounded-full animate-spin" />
        <span>Loading system stats...</span>
      </div>
    )
  }

  if (error) {
    return (
      <div className="w-full h-full flex items-center justify-center gap-2 text-destructive text-sm font-mono">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="10" />
          <line x1="15" y1="9" x2="9" y2="15" />
          <line x1="9" y1="9" x2="15" y2="15" />
        </svg>
        <span>{error}</span>
      </div>
    )
  }

  return (
    <div className="w-full h-full flex flex-col gap-3 p-2 overflow-y-auto text-[11px] font-mono text-foreground scrollbar-thin">
      <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
        {stats.cpu && cpuHistory.length > 1 && (
          <CpuCard cpu={stats.cpu} load={stats.load} />
        )}
        {stats.memory && memHistory.length > 1 && (
          <MemoryCard memory={stats.memory} history={memHistory} />
        )}
        {stats.gpu && gpuHistory.length > 1 && (
          <GpuCard gpu={stats.gpu} history={gpuHistory} />
        )}
        {stats.disk && (
          <DiskCard disk={stats.disk} />
        )}
        {stats.network && netHistory.length > 1 && (
          <NetworkCard network={stats.network} history={netHistory} />
        )}
        {stats.battery && stats.battery.has_battery && (
          <BatteryCard battery={stats.battery} uptime={stats.uptime} />
        )}
      </div>

      <ProcessesTable processes={processes} />
    </div>
  )
}

export function registerStatsPane(): void {
  paneRegistry.register({
    kind: 'stats',
    title: 'Stats',
    icon: StatsIcon,
    component: StatsPane,
    contextMenuActions: (paneId) => [
      {
        label: 'Refresh',
        action: () => {
          window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'refresh' } }))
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
