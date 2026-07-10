import { useState, useEffect } from 'react'
import { useLayoutStore } from '@/store/layout-store'
import { useSettingsStore } from '@/store/settings-store'
import { useStatusBarStore } from '@/store/status-bar-store'
import { Button } from './ui/button'
import { ChevronDown, ChevronUp, Globe } from 'lucide-react'
import { GitBranch } from '@mynaui/icons-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import type { Environment } from '@/lib/api'

interface StatusBarProps {
  mode: 'normal' | 'floating'
  hovered: boolean
  onHoverChange: (hovered: boolean) => void
}

function StatusBarContent({ onToggleMode, modeLabel }: {
  onToggleMode: () => void
  modeLabel: string
}) {
  const status = useStatusBarStore(s => s.status)
  const workspaces = useLayoutStore(s => s.workspaces)
  const focusedWs = useLayoutStore(s => s.focusedWs)

  const [environments, setEnvironments] = useState<Environment[]>([])
  const [activeEnv, setActiveEnv] = useState<string>('')

  const currentWorkspace = workspaces[focusedWs]
  const workspaceId = currentWorkspace?.id

  useEffect(() => {
    if (!workspaceId) return
    loadEnvironments()
  }, [workspaceId])

  const loadEnvironments = async () => {
    try {
      const { environmentApi } = await import('@/lib/api')
      const envs = await environmentApi.list(workspaceId!)
      setEnvironments(envs)

      const result = await environmentApi.getActive(workspaceId!)
      if (result.activeEnvironmentId) {
        const active = envs.find((e: Environment) => e.id === result.activeEnvironmentId)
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
      await environmentApi.setActive(workspaceId!, env.id)
      setActiveEnv(env.name)
    } catch (e) {
      console.error('Failed to set environment:', e)
    }
  }

  const statusColor = status === 'DRAGGING' ? 'text-orange-500' : 'text-foreground'

  return (
    <div className="flex py-2 px-2.5 justify-between items-center gap-0.5 text-xs text-muted-foreground">
      <div className="flex items-center gap-3">
        <span className={statusColor + ' w-20 shrink-0'}>{status}</span>
        <span className="text-border w-16 shrink-0 text-center">-------</span>
        <DropdownMenu>
          <DropdownMenuTrigger className='flex items-center gap-1 w-36 shrink-0 hover:bg-accent/20 rounded px-1 py-0.5 cursor-pointer'>
            <Globe className='size-3 stroke-3' />
            <span className="text-foreground truncate">{activeEnv || 'No env'}</span>
            <ChevronDown className='size-2.5' />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-[140px]">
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
      </div>
      <div className='flex items-center gap-4'>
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
