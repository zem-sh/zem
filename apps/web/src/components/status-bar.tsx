import { useState, useEffect, useRef } from 'react'
import { cycleFocusedPane, useLayoutStore } from '@/store/layout-store'
import { useSettingsStore } from '@/store/settings-store'
import { useStatusBarStore } from '@/store/status-bar-store'
import { useActionStore } from '@/store/action-store'
import { useConnectionStore } from '@/store/connection-store'
import { useFlashStore } from '@/store/flash-store'
import { Button } from './ui/button'
import { ChevronDown, ChevronUp, Globe } from 'lucide-react'
import { CogFour, GitBranch } from '@mynaui/icons-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { AddonActionItem } from '@/components/addon-action-item'
import type { Environment } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePendingSequence } from '@zem-sh/keybinding'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { TaskStatusMenu } from '@/components/task-status-menu'
import { useSidebar } from './ui/sidebar'
import { useHorizontalSwipe } from '@/hooks/use-horizontal-swipe'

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
  const appMode = useStatusBarStore(s => s.appMode)
  const selectModeState = useStatusBarStore(s => s.selectMode)
  const terminalMode = useStatusBarStore(s => s.terminalMode)
  const focusedPaneId = useLayoutStore(s => s.focusedPaneId)
  const pending = usePendingSequence(getKeybindingEngine())
  const engine = getKeybindingEngine()
  const [zemxActive, setZemxActive] = useState(() => engine.isScopeActive('zemx'))
  useEffect(() => {
    return engine.subscribeActiveScopes((scopes) => setZemxActive(scopes.includes('zemx')))
  }, [engine])
  const projects = useLayoutStore(s => s.projects)
  const focusedWs = useLayoutStore(s => s.focusedWs)
  const { statusBarLeftItems, statusBarRightItems, loadSettings } = useActionStore()
  const setSettingsOpen = useSettingsStore(s => s.setSettingsOpen)
  const setSettingsTab = useSettingsStore(s => s.setSettingsTab)
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const { isMobile } = useSidebar()
  // On phones the bar doubles as the pane switcher: swiping left/right steps
  // through the tab's panes, and the grid scrolls the focused pane into view.
  const swipe = useHorizontalSwipe(cycleFocusedPane)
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
    window.addEventListener('action_positions_changed', handler)
    return () => window.removeEventListener('action_positions_changed', handler)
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

  const appModeLabel: Record<typeof appMode, string> = {
    NORMAL: 'NORMAL',
    DRAGGING: 'DRAGGING',
  }
  const appModeColor: Record<typeof appMode, string> = {
    NORMAL: 'text-foreground',
    DRAGGING: 'text-orange-500',
  }
  const isZemMode = pending !== null && pending.length > 0
  const visualMode = selectModeState?.paneId === focusedPaneId ? selectModeState.mode : null
  const visualLabel = visualMode === 'VISUAL_LINE' ? 'VISUAL LINE' : visualMode === 'VISUAL' ? 'VISUAL' : null
  const focusedTerminalMode = terminalMode?.paneId === focusedPaneId ? terminalMode : null
  const terminalModeLabel = focusedTerminalMode?.mode ?? null
  const flashActive = useFlashStore(s => s.active)
  // Keybinding modes take precedence over pane-specific modes: while ZEM is
  // waiting for the next chord, the terminal's INSERT/NORMAL state must not
  // hide the active app-level mode. ZEMX is the persistent variant of ZEM.
  const modeLabel_ = flashActive
    ? 'FLASH'
    : zemxActive
      ? 'ZEMX'
      : isZemMode
        ? 'ZEM'
        : terminalModeLabel
        ?? visualLabel
        ?? appModeLabel[appMode]
  const modeColor = flashActive
    ? 'text-primary font-semibold tracking-wider'
    : zemxActive
      ? 'text-red-500 font-semibold tracking-wider'
      : isZemMode
        ? 'text-amber-400 font-semibold tracking-wider'
        : terminalModeLabel === 'VISUAL' || terminalModeLabel === 'VISUAL_LINE'
          ? 'text-purple-400 font-semibold tracking-wider'
          : terminalModeLabel === 'NORMAL'
            ? 'text-blue-400 font-semibold tracking-wider'
            : appModeColor[appMode]

  return (
    <div
      className={cn(
        "flex select-none justify-between items-center gap-2 overflow-x-auto scrollbar-none px-2.5 text-xs text-muted-foreground",
        isMobile ? "touch-pan-y" : "touch-pan-x",
        isMobile && "mx-2 mb-[max(0.5rem,env(safe-area-inset-bottom))] flex-col-reverse items-stretch gap-1",
        className,
      )}
      {...(isMobile ? swipe : {})}
    >
      <div className={cn("flex items-center gap-2 md:gap-3", isMobile ? "w-full min-w-0 overflow-x-auto scrollbar-none" : "shrink-0")}>
        <button
          type="button"
          className={cn(
            'min-w-10 md:min-w-12 shrink-0 cursor-default bg-transparent p-0 text-left font-mono',
            (zemxActive || isZemMode) && 'cursor-pointer hover:opacity-80',
            modeColor,
          )}
          onClick={() => {
            if (zemxActive || isZemMode) engine.exitTransientModes()
          }}
          aria-label={zemxActive || isZemMode ? 'Exit keybinding mode' : undefined}
        >{modeLabel_}</button>
        <DropdownMenu>
          <DropdownMenuTrigger className='flex items-center gap-1 w-auto max-w-28 md:w-30 shrink-0 hover:bg-accent/20 rounded px-1 py-0.5 cursor-pointer'>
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
        {projectId !== undefined && <TaskStatusMenu key={projectId} projectId={projectId} />}
        {statusBarLeftItems.map((item) => (
          <AddonActionItem key={`${item.addon_id}-${item.item_id}`} item={item} />
        ))}
        {isMobile && (
          <Button
            onClick={() => { setSettingsOpen(true); setSettingsTab('general') }}
            title="Settings"
            aria-label="Settings"
            variant="ghost"
            size="icon-xs"
            className="ml-auto shrink-0"
          >
            <CogFour strokeWidth={2.5} />
          </Button>
        )}
      </div>
      {(!isMobile || statusBarRightItems.length > 0) && (
        <div className={cn('flex shrink-0 items-center gap-2 md:gap-4', isMobile && 'w-full justify-end')}>
          {statusBarRightItems.map((item) => (
            <AddonActionItem key={`${item.addon_id}-${item.item_id}`} item={item} />
          ))}
          {!isMobile && (
            <Button
              onClick={(e) => { e.stopPropagation(); onToggleMode() }}
              title={modeLabel}
              variant="ghost"
              size={"icon-xs"}
            >
              {modeLabel === 'Float status bar' ? <ChevronDown /> : <ChevronUp />}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

export function StatusBar({ mode, hovered, onHoverChange }: StatusBarProps) {
  const toggleStatusBarMode = useSettingsStore(s => s.toggleStatusBarMode)
  const { isMobile } = useSidebar()

  // Hover-revealed bars are pointer-only; mobile keeps the status bar docked.
  if (mode === 'normal' || isMobile) {
    return (
      <StatusBarContent
        onToggleMode={toggleStatusBarMode}
        modeLabel="Float status bar"
        // The pane grid keeps its own gutter on every side; the docked bar sits
        // below it with the same 8px inset the tab bar has at the top.
        className={isMobile ? 'py-1' : 'pb-2'}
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
        className="transition-transform bg-background duration-200 ease-out"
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


