import { useState, useEffect, useRef, useCallback } from 'react'
import { useLayoutStore } from '@/store/layout-store'
import { useSettingsStore } from '@/store/settings-store'
import { useStatusBarStore } from '@/store/status-bar-store'
import { useAddonUiStore } from '@/store/addon-ui-store'
import { useConnectionStore } from '@/store/connection-store'
import { Button } from './ui/button'
import { ChevronDown, ChevronUp, Globe, Square } from 'lucide-react'
import { GitBranch } from '@mynaui/icons-react'
import { resolvePaneIcon } from '@/lib/pane-icons'
import { Select, SelectContent, SelectItem, SelectTrigger } from './ui/select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import type { Environment, EffectiveAddonUiItem } from '@/lib/api'
import { cn } from '@/lib/utils'

interface StatusBarProps {
  mode: 'normal' | 'floating'
  hovered: boolean
  onHoverChange: (hovered: boolean) => void
}

function StatusBarContent({ onToggleMode, modeLabel, className }: {
  onToggleMode: () => void
  modeLabel: string
  className?: string
}) {
  const status = useStatusBarStore(s => s.status)
  const projects = useLayoutStore(s => s.projects)
  const focusedWs = useLayoutStore(s => s.focusedWs)
  const { statusBarLeftItems, statusBarRightItems, loadSettings } = useAddonUiStore()
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const loadedWorkspaceRef = useRef<number | null>(null)

  const [environments, setEnvironments] = useState<Environment[]>([])
  const [activeEnv, setActiveEnv] = useState<string>('')

  const currentProject = projects[focusedWs]
  const projectId = currentProject?.id
  const workspaceId = activeWorkspace?.workspaceId

  useEffect(() => {
    if (!projectId) return
    loadEnvironments()
  }, [projectId])

  useEffect(() => {
    if (workspaceId && loadedWorkspaceRef.current !== workspaceId) {
      loadedWorkspaceRef.current = workspaceId
      loadSettings(workspaceId)
    }
  }, [workspaceId, loadSettings])

  // Listen for UI settings changes
  useEffect(() => {
    const handler = () => {
      if (workspaceId) loadSettings(workspaceId)
    }
    window.addEventListener('addon_ui_settings_changed', handler)
    return () => window.removeEventListener('addon_ui_settings_changed', handler)
  }, [workspaceId, loadSettings])

  const loadEnvironments = async () => {
    try {
      const { environmentApi } = await import('@/lib/api')
      const envs = await environmentApi.list(projectId!)
      setEnvironments(envs)

      const activeEnvId = currentProject?.activeEnvironmentId
      if (activeEnvId) {
        const active = envs.find((e: Environment) => e.id === activeEnvId)
        setActiveEnv(active?.name ?? '')
      } else if (envs.length > 0) {
        setActiveEnv(envs[0].name)
      } else {
        setActiveEnv('')
      }
    } catch {
      setEnvironments([])
      setActiveEnv('')
    }
  }

  const handleSetEnvironment = async (env: Environment) => {
    try {
      const { environmentApi } = await import('@/lib/api')
      await environmentApi.setActive(projectId!, env.id)
      setActiveEnv(env.name)
    } catch (e) {
      console.error('Failed to set environment:', e)
    }
  }

  const statusColor = status === 'DRAGGING' ? 'text-orange-500' : 'text-foreground'

  return (
    <div className={cn("flex px-2.5 justify-between items-center gap-0.5 text-xs text-muted-foreground", className)}>
      <div className="flex items-center gap-3">
        <span className={statusColor + ' w-20 shrink-0'}>{status}</span>
        <span className="text-border w-16 shrink-0 text-center">-------</span>
        <DropdownMenu>
          <DropdownMenuTrigger className='flex items-center gap-1 w-36 shrink-0 hover:bg-accent/20 rounded px-1 py-0.5 cursor-pointer'>
            <Globe className='size-3 stroke-3' />
            <span className="text-foreground truncate">{activeEnv || 'No env'}</span>
            <ChevronDown className='size-2.5' />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-35">
            {environments.length === 0 ? (
              <DropdownMenuItem disabled>No environments</DropdownMenuItem>
            ) : (
              environments.map(env => (
                <DropdownMenuItem
                  key={env.id}
                  onClick={() => handleSetEnvironment(env)}
                  className={env.name === activeEnv ? 'font-medium' : ''}
                >
                  {env.name}
                  {env.name === activeEnv && <span className="ml-auto text-green-500">✓</span>}
                </DropdownMenuItem>
              ))
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="text-border w-4 shrink-0 text-center">|</span>
        <span className='w-8 shrink-0 text-center'>[{'—'}]</span>
        {statusBarLeftItems.map((item) => (
          <AddonStatusItem key={`${item.addon_id}-${item.item_id}`} item={item} />
        ))}
      </div>
      <div className='flex items-center gap-4'>
        {statusBarRightItems.map((item) => (
          <AddonStatusItem key={`${item.addon_id}-${item.item_id}`} item={item} />
        ))}
        <div className='flex items-center gap-1 w-20 shrink-0'>
          <GitBranch className='size-3 stroke-3' />
          <span className="truncate">main</span>
        </div>
        <span className='text-green-500 w-8 shrink-0 text-right'>+24</span>
        <span className='text-red-500 w-8 shrink-0 text-right'>+24</span>
        <Button
          onClick={(e) => { e.stopPropagation(); onToggleMode() }}
          title={modeLabel}
          variant="ghost"
          size={"icon-xs"}
        >
          {modeLabel === 'Float status bar' ? <ChevronDown /> : <ChevronUp />}
        </Button>
      </div>
    </div>
  )
}

export function StatusBar({ mode, hovered, onHoverChange }: StatusBarProps) {
  const toggleStatusBarMode = useSettingsStore(s => s.toggleStatusBarMode)

  if (mode === 'normal') {
    return (
      <StatusBarContent
        onToggleMode={toggleStatusBarMode}
        modeLabel="Float status bar"
        className="-mt-2 pb-1"
      />
    )
  }

  return (
    <div
      className="absolute bottom-0 left-0 right-0 z-20"
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
    >
      <div
        className="transition-transform bg-background py-2 duration-200 ease-out"
        style={{ transform: hovered ? 'translateY(0)' : 'translateY(100%)' }}
      >
        <StatusBarContent
          onToggleMode={toggleStatusBarMode}
          modeLabel="Pin status bar"
        />
      </div>
    </div>
  )
}

interface StatusAction {
  type: 'click' | 'select'
  command: string
  current_value?: string
  options?: Array<{ value: string; label: string }>
}

interface StatusViewElement {
  type: string
  value: string
  color: string
}

interface StatusBadge {
  value: string
  color: string
}

interface StatusData {
  view: StatusViewElement[]
  badge?: StatusBadge
  action?: StatusAction
}

function AddonStatusItem({ item }: { item: EffectiveAddonUiItem }) {
  const [statusData, setStatusData] = useState<StatusData | null>(null)
  const [loading, setLoading] = useState(true)
  const [version, setVersion] = useState(0)

  const loadAddonStatus = useCallback(async () => {
    try {
      const { addonApi } = await import('@/lib/api')
      const addons = await addonApi.listInstalled()
      const addon = addons.find((a: any) => a.id === item.addon_id)
      
      if (!addon) {
        setLoading(false)
        return
      }

      const status = addon.statuses?.find((s: any) => s.id === item.item_id)
      console.log('[AddonStatusItem] Loaded status:', status?.id, 'view:', status?.view)

      if (status) {
        setStatusData({
          view: status.view || [],
          badge: status.badge || undefined,
          action: status.ui_action || undefined,
        })
      }
    } catch (e) {
      console.error('[AddonStatusItem] Error:', e)
    } finally {
      setLoading(false)
    }
  }, [item.addon_id, item.item_id])

  useEffect(() => {
    loadAddonStatus()
  }, [loadAddonStatus])

  // Listen for addon_status_updated events
  useEffect(() => {
    const handler = (e: Event) => {
      const payload = (e as CustomEvent).detail
      if (payload?.addon_id === item.addon_id && payload?.status_id === item.item_id) {
        setVersion(v => v + 1)
        loadAddonStatus()
      }
    }
    window.addEventListener('addon_status_updated', handler)
    return () => window.removeEventListener('addon_status_updated', handler)
  }, [item.addon_id, item.item_id, loadAddonStatus])

  const handleClick = async () => {
    if (!statusData?.action || statusData.action.type !== 'click') return
    try {
      const { commandApi } = await import('@/lib/api')
      await commandApi.run(statusData.action.command, { addon: item.addon_id })
    } catch (e) {
      console.error('[AddonStatusItem] Command failed:', e)
    }
  }

  const handleSelect = async (value: string) => {
    console.log('[AddonStatusItem] Select changed:', value)
    if (!statusData?.action || statusData.action.type !== 'select') return
    try {
      const { commandApi } = await import('@/lib/api')
      console.log('[AddonStatusItem] Running command:', statusData.action.command, { format: value })
      const result = await commandApi.run(statusData.action.command, {
        addon: item.addon_id,
        params: JSON.stringify({ format: value }),
      })
      console.log('[AddonStatusItem] Command result:', result)
    } catch (e) {
      console.error('[AddonStatusItem] Command failed:', e)
    }
  }

  const renderViewElement = (element: StatusViewElement, index: number) => {
    // Parse value format: "icon:clock" or "emoji:⏰" or plain text
    if (element.type === 'icon' || element.value.startsWith('icon:')) {
      const iconName = element.value.startsWith('icon:') ? element.value.slice(5) : element.value
      const IconComponent = resolvePaneIcon(iconName, Square)
      return (
        <span key={index} style={{ color: element.color || undefined }}>
          <IconComponent className="size-3" />
        </span>
      )
    }

    if (element.value.startsWith('emoji:')) {
      const emoji = element.value.slice(6)
      return (
        <span
          key={index}
          className="text-[11px]"
          style={{ color: element.color || undefined }}
        >
          {emoji}
        </span>
      )
    }

    if (element.type === 'separator') {
      return (
        <span
          key={index}
          className="text-border text-[11px]"
        >
          |
        </span>
      )
    }

    return (
      <span
        key={index}
        className="text-[11px]"
        style={{ color: element.color || undefined }}
      >
        {element.value}
      </span>
    )
  }

  if (loading || !statusData) return null

  const isClickable = statusData.action?.type === 'click'
  const isSelect = statusData.action?.type === 'select'

  // Render select menu - show view as display, options for selection
  if (isSelect && statusData.action?.options) {
    return (
      <Select
        value={statusData.action.current_value || ''}
        onValueChange={(val) => handleSelect(String(val))}
      >
        <SelectTrigger className="h-auto p-0 border-none bg-transparent hover:bg-accent/20 min-w-0">
          <div className="flex items-center gap-1">
            {statusData.view.map((element, i) => renderViewElement(element, i))}
          </div>
        </SelectTrigger>
        <SelectContent>
          {statusData.action.options.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }

  // Render view elements
  if (statusData.view.length > 0 || statusData.badge) {
    return (
      <div
        className={cn("flex items-center gap-1", isClickable && "cursor-pointer hover:opacity-80")}
        onClick={handleClick}
      >
        {statusData.view.map((element, i) => renderViewElement(element, i))}
        {statusData.badge && (
          <span
            className="text-[9px] px-1 py-0.5 rounded font-medium"
            style={{ backgroundColor: statusData.badge.color || '#666', color: '#fff' }}
          >
            {statusData.badge.value}
          </span>
        )}
      </div>
    )
  }

  return null
}
