import { useState, useEffect } from 'react'
import { cycleFocusedPane, useLayoutStore } from '@/store/layout-store'
import { useSettingsStore } from '@/store/settings-store'
import { useStatusBarStore } from '@/store/status-bar-store'
import { useAddonStatusStore } from '@/store/addon-status-store'
import { useFlashStore } from '@/store/flash-store'
import { ChevronDownIcon, GlobeIcon, InternetIcon, ServerIcon, Settings01Icon } from '@hugeicons/core-free-icons'
import { AddonStatusItem } from '@/components/addon-status-item'
import { ServersMenu } from '@/components/popover'
import type { Environment } from '@/lib/api'
import { invalidateQueries, useEnvironments } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { usePendingSequence } from '@zem-sh/keybinding'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { TaskStatusMenu } from '@/components/task-status-menu'
import { useHorizontalSwipe } from '@/hooks/use-horizontal-swipe'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
} from '@zem-sh/ui'
import { useSidebar } from '@/components/sidebar'
import { useContextMenuStore } from '@/store/context-menu-store'

interface StatusBarProps {
  mode: 'normal' | 'floating'
  hovered: boolean
  onHoverChange: (hovered: boolean) => void
}

function StatusBarContent({ className }: {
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
  // Only the two fields the bar shows: layout churn (pane/column geometry) the
  // bar does not care about.
  const sessionId = useLayoutStore(s => s.sessions[s.focusedWs]?.id ?? null)
  const activeEnvironmentId = useLayoutStore(s => s.sessions[s.focusedWs]?.activeEnvironmentId ?? null)
  const { statusBarLeftItems, statusBarRightItems, loadSettings } = useAddonStatusStore()
  const setSettingsOpen = useSettingsStore(s => s.setSettingsOpen)
  const setSettingsTab = useSettingsStore(s => s.setSettingsTab)
  const { isMobile } = useSidebar()
  // On phones the bar doubles as the pane switcher: swiping left/right steps
  // through the tab's panes, and the grid scrolls the focused pane into view.
  const swipe = useHorizontalSwipe(cycleFocusedPane)


  // Environments come from a query the `environment_*` events invalidate, so a
  // newly created one appears without a reload.
  const { data: environments = [] } = useEnvironments(sessionId ?? undefined)
  // The server resolves a session's variables from its active environment and
  // falls back to `development` when that is unset or no longer exists, so the
  // label names the environment the values actually come from.
  const activeEnv =
    environments.find(e => e.id === activeEnvironmentId)?.name
    ?? 'development'

  useEffect(() => {
    loadSettings()
  }, [loadSettings])

  // Listen for UI settings changes
  useEffect(() => {
    const handler = () => {
      loadSettings()
    }
    window.addEventListener('status_positions_changed', handler)
    return () => window.removeEventListener('status_positions_changed', handler)
  }, [loadSettings])

  const handleSetEnvironment = async (env: Environment) => {
    try {
      const { environmentApi } = await import('@/lib/api')
      await environmentApi.setActive(sessionId!, env.id)
      // The label is derived from the session, so refresh it now instead of
      // waiting for the `session_updated` event to come back.
      invalidateQueries({ queryKey: ['sessions'] })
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
    DRAGGING: 'text-orange-700 dark:text-orange-400',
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
      ? 'text-red-700 dark:text-red-400 font-semibold tracking-wider'
      : isZemMode
        ? 'text-amber-800 dark:text-amber-400 font-semibold tracking-wider'
        : terminalModeLabel === 'VISUAL' || terminalModeLabel === 'VISUAL_LINE'
          ? 'text-violet-700 dark:text-violet-400 font-semibold tracking-wider'
          : terminalModeLabel === 'NORMAL'
            ? 'text-blue-700 dark:text-blue-400 font-semibold tracking-wider'
            : appModeColor[appMode]

  const showBarContextMenu = (e: React.MouseEvent) => {
    e.preventDefault()
    const floating = useSettingsStore.getState().statusBarMode === 'floating'
    useContextMenuStore.getState().show(e.clientX, e.clientY, [
      {
        type: 'item',
        label: floating ? 'Dock Status Bar' : 'Float Status Bar',
        onClick: () => useSettingsStore.getState().toggleStatusBarMode(),
      },
    ])
  }

  return (
    <div
      data-chat-composer-form=""
      onContextMenu={showBarContextMenu}
      className={cn(
        "flex select-none justify-between items-center gap-2 overflow-x-auto scrollbar-none text-xs text-muted-foreground pl-2",
        isMobile ? "touch-pan-y" : "touch-pan-x",
        isMobile && "mx-2 mb-[max(0.5rem,env(safe-area-inset-bottom))] flex-col-reverse items-stretch gap-1",
        className,
      )}
      {...(isMobile ? swipe : {})}
    >
      <div className="flex shrink-0 items-center justify-between gap-1">
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            className={cn(
              'h-5 min-w-10 md:min-w-12 shrink-0 cursor-default rounded bg-transparent px-1 text-left font-mono transition-colors',
              (zemxActive || isZemMode) && 'cursor-pointer hover:bg-accent/20',
              modeColor,
            )}
            onClick={() => {
              if (zemxActive || isZemMode) engine.exitTransientModes()
            }}
            aria-label={zemxActive || isZemMode ? 'Exit keybinding mode' : undefined}
          >{modeLabel_}</button>
          <DropdownMenu>
            <DropdownMenuTrigger className='flex h-5 w-auto  shrink-0 cursor-pointer items-center gap-1 rounded px-1 transition-colors hover:bg-accent/20'>
              <Icon icon={InternetIcon} size='md' />
              <span className="text-foreground truncate">{activeEnv || 'No env'}</span>
              <Icon icon={ChevronDownIcon} size="xs" />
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
                    {env.name === activeEnv && <span className="ml-auto text-green-800 dark:text-green-400">✓</span>}
                  </DropdownMenuItem>
                ))
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {sessionId != null && <TaskStatusMenu key={sessionId} sessionId={sessionId} />}
        </div>
        {isMobile && (
          <div className="flex shrink-0 items-center gap-1">
            <ServersMenu
              side="top"
              align="end"
              trigger={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title="Servers"
                  aria-label="Servers"
                >
                  <Icon icon={ServerIcon} strokeWidth={2.5} />
                </Button>
              }
            />
            <Button
              onClick={() => { setSettingsOpen(true); setSettingsTab('general') }}
              title="Settings"
              aria-label="Settings"
              variant="ghost"
              size="icon-sm"
              className="shrink-0"
            >
              <Icon icon={Settings01Icon} strokeWidth={2.5} />
            </Button>
          </div>
        )}
      </div>
      {(!isMobile || statusBarLeftItems.length > 0 || statusBarRightItems.length > 0) && (
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <div className={cn("flex items-center gap-2.5", isMobile && "min-w-0 flex-1 overflow-x-auto scrollbar-none")}>
            {statusBarLeftItems.map((item) => (
              <AddonStatusItem key={`${item.addon_id}-${item.item_id}`} item={item} />
            ))}
          </div>
          {statusBarRightItems.length > 0 && (
            <div className='ml-auto flex shrink-0 items-center justify-end gap-2.5 px-2'>
              {statusBarRightItems.map((item) => (
                <AddonStatusItem key={`${item.addon_id}-${item.item_id}`} item={item} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function StatusBar({ mode, hovered, onHoverChange }: StatusBarProps) {
  const { isMobile } = useSidebar()

  // Hover-revealed bars are pointer-only; mobile keeps the status bar docked.
  if (mode === 'normal' || isMobile) {
    return (
      <StatusBarContent
        // The pane grid keeps its own gutter on every side; the docked bar sits
        // below it with the same 8px inset the tab bar has at the top.
        className={isMobile ? 'py-1' : 'pb-2'}
      />
    )
  }

  return (
    <div
      className="absolute bottom-0 left-0 right-0 z-50"
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
    >
      <div
        data-chat-composer-form=""
        className="transition-transform bg-background/70 backdrop-blur-3xl duration-200 ease-out"
        style={{ transform: hovered ? 'translateY(0)' : 'translateY(100%)' }}
      >
        <StatusBarContent />
      </div>
    </div>
  )
}

