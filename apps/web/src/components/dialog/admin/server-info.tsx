import { useQuery } from '@tanstack/react-query'
import { SettingsSection } from '../settings/shared'
import { apiFetch } from '@/lib/api-client'

interface ServerInfo {
  version: string
  uptime: string
  data_dir: string
  platform: string
  pid: number
  address: string
}

export function ServerInfoPanel() {
  const { data: info, isLoading } = useQuery({
    queryKey: ['server-info'],
    queryFn: async () => {
      const res = await apiFetch<{ data: ServerInfo }>('/api/admin/server-info')
      return res.data
    },
    staleTime: 30_000,
  })

  return (
    <SettingsSection title="SERVER INFO" loading={isLoading}>
      {!info ? null : (
        <div className="space-y-1">
          {[
            { label: 'Version', value: info.version },
            { label: 'Uptime', value: info.uptime },
            { label: 'Platform', value: info.platform },
            { label: 'PID', value: String(info.pid) },
            { label: 'Address', value: info.address },
            { label: 'Data Directory', value: info.data_dir },
          ].map((item) => (
            <div key={item.label} className="flex items-center justify-between px-2 py-1.5">
              <span className="text-xs text-muted-foreground">{item.label}</span>
              <span className="text-xs font-mono text-foreground">{item.value}</span>
            </div>
          ))}
        </div>
      )}
    </SettingsSection>
  )
}
