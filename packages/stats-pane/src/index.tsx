import { useState, useEffect, useCallback, useRef } from 'react'
import { paneRegistry, type PaneComponentProps } from '@maal/pane'
import { LiveLineChart, type LiveLinePoint } from './components/charts/live-line-chart'
import { LiveLine } from './components/charts/live-line'
import { StatsCard } from './components/stats-card'
import { BarChart, Bar } from './components/charts/bar-chart'
import { LineChart, Line } from './components/charts/line-chart'
import { Grid } from './components/charts/grid'
import './styles.css'

let addonApi: {
  runPaneCommand: (paneId: number, command: string, params?: string) => Promise<unknown>
} = { runPaneCommand: async () => null }

export function setAddonApi(api: typeof addonApi) {
  addonApi = api
}

interface CpuStats { usage: number; cores: number; per_core: number[]; temp?: number }
interface MemoryStats { total: number; used: number; free: number; usage: number }
interface DiskStats { total: number; used: number; free: number; usage: number; mount: string }
interface NetworkStats { bytes_sent: number; bytes_recv: number }
interface LoadStats { one: number; five: number; fifteen: number }
interface GpuStats { model: string; vram: string; utilization?: number }
interface BatteryStats { has_battery: boolean; percent?: number; state?: string; vendor?: string; model?: string; time_to_full?: number; time_to_empty?: number; cycle_count?: number; temperature?: number }

interface SystemStats {
  cpu?: CpuStats
  memory?: MemoryStats
  disk?: DiskStats
  network?: NetworkStats
  uptime?: number
  load?: LoadStats
  gpu?: GpuStats
  battery?: BatteryStats
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i]
}

function formatSpeed(bytesPerSec: number): string {
  if (bytesPerSec === 0) return '0 B/s'
  const k = 1024
  const sizes = ['B/s', 'KB/s', 'MB/s', 'GB/s']
  const i = Math.floor(Math.log(bytesPerSec) / Math.log(k))
  return parseFloat((bytesPerSec / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i]
}

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h ${mins}m`
  if (hours > 0) return `${hours}h ${mins}m`
  return `${mins}m`
}

function UsageBar({ value, max, gradient }: { value: number; max: number; gradient?: string }) {
  const pct = max > 0 ? Math.min((value / max) * 100, 100) : 0
  return (
    <div className="flex w-full h-3 mx-3 my-6 items-center bg-muted rounded-full overflow-hidden">
      <div
        className="h-full rounded-full transition-all duration-500"
        style={{
          width: `${pct}%`,
          background: gradient || '#3b82f6',
        }}
      />
    </div>
  )
}

function RingGauge({ value, size = 56, strokeWidth = 5, strokeColor }: {
  value: number; size?: number; strokeWidth?: number; strokeColor: string
}) {
  const radius = (size - strokeWidth) / 2
  const circumference = radius * 2 * Math.PI
  const offset = circumference - (value / 100) * circumference

  return (
    <svg width={size} height={size}>
      <circle fill="none" stroke="currentColor" className="text-muted/30" strokeWidth={strokeWidth} r={radius} cx={size / 2} cy={size / 2} />
      <circle fill="none" className={strokeColor} strokeWidth={strokeWidth} r={radius} cx={size / 2} cy={size / 2}
        strokeDasharray={circumference} strokeDashoffset={offset} strokeLinecap="round"
        style={{ transition: 'stroke-dashoffset 0.6s cubic-bezier(0.4, 0, 0.2, 1)' }}
        transform={`rotate(-90 ${size / 2} ${size / 2})`} />
    </svg>
  )
}

function StatCard({ title, children, icon, span = false }: { title: string; children: React.ReactNode; icon: React.ReactNode; span?: boolean }) {
  return (
    <div className={`border border-border rounded-md overflow-hidden bg-card ${span ? 'col-span-2 max-sm:col-span-1' : ''}`}>
      <div className="flex items-center gap-1.5 px-2 py-1.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground border-b border-border bg-muted/50 [&>svg]:opacity-60">
        {icon}
        <span>{title}</span>
      </div>
      <div className="p-2 flex flex-col gap-1.5">
        {children}
      </div>
    </div>
  )
}

const CpuIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="4" width="16" height="16" rx="2" />
    <rect x="9" y="9" width="6" height="6" />
    <path d="M15 2v2M9 2v2M15 20v2M9 20v2M2 15h2M2 9h2M20 15h2M20 9h2" />
  </svg>
)

const MemIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 19v-14h4l2 3h6v11" />
    <path d="M6 19h12" />
  </svg>
)

const DiskIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)

const NetIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12h14M12 5l7 7-7 7" />
  </svg>
)

const GpuIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="6" width="20" height="12" rx="2" />
    <path d="M6 6V4M10 6V4M14 6V4M18 6V4M6 18v2M18 18v2" />
  </svg>
)

const BatteryIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="1" y="6" width="18" height="12" rx="2" />
    <path d="M23 10v4" />
  </svg>
)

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
  const netHistoryRef = useRef<{ time: number; sent: number; recv: number }[]>([])
  const [netHistory, setNetHistory] = useState<{ time: number; sent: number; recv: number }[]>([])

  const fetchStats = useCallback(async () => {
    try {
      const result = await addonApi.runPaneCommand(paneId, 'get_stats')

      if (result) {
        const r = result as { success: boolean; data: {
          cpu: CpuStats
          memory: MemoryStats
          disk: DiskStats
          network: NetworkStats
          uptime: { seconds: number }
          load: LoadStats
          gpu: GpuStats
          battery: BatteryStats
        }}

        if (r.success && r.data) {
          const newStats: SystemStats = {}

          // CPU
          if (r.data.cpu) {
            newStats.cpu = r.data.cpu
            const now = Date.now() / 1000
            cpuHistoryRef.current.push({ time: now, value: r.data.cpu.usage })
            if (cpuHistoryRef.current.length > 60) cpuHistoryRef.current.shift()
            setCpuHistory([...cpuHistoryRef.current])
          }

          // Memory
          if (r.data.memory) {
            newStats.memory = r.data.memory
            const now = Date.now() / 1000
            memHistoryRef.current.push({ time: now, value: r.data.memory.usage })
            if (memHistoryRef.current.length > 60) memHistoryRef.current.shift()
            setMemHistory([...memHistoryRef.current])
          }

          // Disk
          if (r.data.disk) newStats.disk = r.data.disk

          // Network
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

          // Uptime
          if (r.data.uptime) newStats.uptime = r.data.uptime.seconds

          // Load
          if (r.data.load) newStats.load = r.data.load

          // GPU
          if (r.data.gpu) {
            newStats.gpu = r.data.gpu
            const now = Date.now() / 1000
            gpuHistoryRef.current.push({ time: now, value: r.data.gpu.utilization ?? 0 })
            if (gpuHistoryRef.current.length > 60) gpuHistoryRef.current.shift()
            setGpuHistory([...gpuHistoryRef.current])
          }

          // Battery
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

  useEffect(() => {
    fetchStats()
    const interval = setInterval(fetchStats, 5000)
    return () => clearInterval(interval)
  }, [fetchStats])

  const cpuPct = stats.cpu?.usage ?? 0
  const memPct = stats.memory?.usage ?? 0
  const diskPct = stats.disk?.usage ?? 0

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
    <div className="w-full h-full flex flex-col gap-3 p-2 overflow-y-auto text-[11px] font-mono text-foreground">

      {/* cards grid */}
      <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
        {/* CPU */}
        {stats.cpu && cpuHistory.length > 1 && (
          <StatsCard
            title="CPU"
            icon={<CpuIcon />}
            badges={[
              { text: stats.cpu.temp != null ? `${stats.cpu.temp.toFixed(1)}°C` : '0 °C', color: '#fdba74' }
            ]}
            number={stats.cpu.usage != null ? Math.round(stats.cpu.usage) : 0}
            footer={[`${stats.load?.one.toFixed(2)} / ${stats.cpu.cores} Cores`]}
          >
            {stats.cpu.per_core && stats.cpu.per_core.length > 0 && (
              <BarChart
                data={stats.cpu.per_core.map((usage, i) => ({ core: `C${i}`, usage }))}
                xDataKey="core"
                height={100}
              >
                <Bar dataKey="usage" fill="#3b82f6" radius={2} />
              </BarChart>
            )}
          </StatsCard>
        )}

        {/* Memory */}
        {stats.memory && memHistory.length > 1 && (
          <StatsCard
            title="Memory"
            icon={<MemIcon />}
            number={memPct}
            badges={[
              { text: formatBytes(stats.memory.used), color: 'rgb(254, 61, 61)' },
              { text: `/ ${formatBytes(stats.memory.total)}` }
            ]}
            footer={[`Free: ${formatBytes(stats.memory.free)}`]}
          >
            <LiveLineChart
              data={memHistory}
              value={memPct}
              dataKey="mem"
              window={30}
              exaggerate
              style={{ height: 100 }}
            >
              <LiveLine badge={false} dataKey="mem" stroke="rgb(254, 61, 61)" strokeWidth={1.5} />
            </LiveLineChart>
          </StatsCard>
        )}

        {/* GPU */}
        {stats.gpu && gpuHistory.length > 1 && (
          <StatsCard
            title="GPU"
            icon={<GpuIcon />}
            number={stats.gpu.utilization ?? 0}
            badges={[
              { text: stats.gpu.vram && stats.gpu.vram !== 'Unknown' ? stats.gpu.vram : '', color: '#c084fc' }
            ]}
            footer={[stats.gpu.model]}
          >
            <LiveLineChart
              data={gpuHistory}
              value={stats.gpu.utilization ?? 0}
              dataKey="gpu"
              window={30}
              exaggerate
              style={{ height: 100 }}
            >
              <LiveLine badge={false} dataKey="gpu" stroke="#a855f7" strokeWidth={1.5} />
            </LiveLineChart>
          </StatsCard>
        )}

        {/* Disk */}
        {stats.disk && (
          <StatsCard
            title={`Disk ${stats.disk.mount}`}
            icon={<DiskIcon />}
            number={stats.disk ? (stats.disk.used / stats.disk.total) * 100 : 0}
            badges={[
              { text: formatBytes(stats.disk.used), color: '#fbbf24' },
              { text: `/ ${formatBytes(stats.disk.total)}` }
            ]}
            footer={[`Free: ${formatBytes(stats.disk.free)}`]}
          >
            <UsageBar
              value={stats.disk.used}
              max={stats.disk.total}
              gradient="linear-gradient(90deg, #f59e0b, #f97316)"
            />
          </StatsCard>
        )}

        {/* Network */}
        {stats.network && netHistory.length > 1 && (
          <StatsCard
            title="Network"
            icon={<NetIcon />}
            badges={[
              { text: `↑ ${formatSpeed(stats.network.bytes_sent)}`, color: '#60a5fa' },
              { text: `↓ ${formatSpeed(stats.network.bytes_recv)}`, color: '#34d399' }
            ]}
          >
            <LineChart
              data={netHistory.map(d => ({ date: new Date(d.time * 1000), sent: d.sent, recv: d.recv }))}
              xDataKey="date"
              style={{ height: 160 }}
            >
              <Grid horizontal />
              <Line dataKey="sent" stroke="#60a5fa" />
              <Line dataKey="recv" stroke="#34d399" />
            </LineChart>
          </StatsCard>
        )}

        {/* Battery */}
        {stats.battery && stats.battery.has_battery && (
          <StatsCard
            title="Battery"
            icon={<BatteryIcon />}
            number={stats.battery.percent ?? 0}
            badges={[

              { text: stats.battery.temperature != null ? `${stats.battery.temperature.toFixed(1)}°C` : '' },
              { text: stats.battery.state || 'Unknown', color: '#4ade80' },
              ...(stats.battery.vendor && stats.battery.vendor !== 'Unknown' ? [{ text: stats.battery.vendor }] : [])
            ]}
            footer={[
              stats.battery.cycle_count != null ? `Cycles: ${stats.battery.cycle_count}` : '',
              stats.uptime ? `Uptime: ${formatUptime(stats.uptime)}` : ''
            ].filter(Boolean)}
          >
            <UsageBar
              value={stats.battery.percent ?? 0}
              max={100}
              gradient="linear-gradient(90deg, #22c55e, #4ade80)"
            />
          </StatsCard>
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
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 20V10M12 20V4M6 20v-6" />
      </svg>
    ),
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
