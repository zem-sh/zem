import { useState, useEffect, useMemo, useRef } from 'react'
import { useActionStore } from '@/store/action-store'
import { useConnectionStore } from '@/store/connection-store'
import { Button } from './ui/button'
import { cn } from '@/lib/utils'
import { useToast } from './toast-provider'

interface TabbarActionsProps {
  className?: string
}

export function TabbarActions({ className }: TabbarActionsProps) {
  const { tabBarItems: commandItems, loadSettings } = useActionStore()
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const [addonCommands, setAddonCommands] = useState<Map<string, { title: string; icon: string }>>(new Map())
  const loadedRef = useRef<number | null>(null)

  const workspaceId = activeWorkspace?.workspaceId

  // Load settings only when workspace changes
  useEffect(() => {
    if (workspaceId && loadedRef.current !== workspaceId) {
      loadedRef.current = workspaceId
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

  // Load addon command details when commandItems change
  useEffect(() => {
    let cancelled = false

    const loadDetails = async () => {
      if (commandItems.length === 0) {
        setAddonCommands(new Map())
        return
      }

      try {
        const { addonApi } = await import('@/lib/api')
        if (cancelled) return

        const details = new Map<string, { title: string; icon: string }>()
        const seenAddons = new Set<string>()
        for (const item of commandItems) {
          if (cancelled) break
          const addonKey = item.addon_id
          if (!seenAddons.has(addonKey)) {
            seenAddons.add(addonKey)
            try {
              const manifest = await addonApi.getManifest(addonKey)
              for (const action of manifest.actions ?? []) {
                if (action.id === item.item_id) {
                  details.set(`${item.addon_id}::${item.item_id}`, {
                    title: action.title || action.id,
                    icon: action.icon || '',
                  })
                }
              }
              for (const cmd of manifest.commands ?? []) {
                if (cmd.name === item.item_id && !cmd.pane) {
                  details.set(`${item.addon_id}::${item.item_id}`, {
                    title: cmd.title || item.item_id,
                    icon: cmd.icon || '',
                  })
                }
              }
            } catch {
              // Addon may not be running, skip
            }
          }
        }
        setAddonCommands(details)
      } catch {
        if (!cancelled) setAddonCommands(new Map())
      }
    }

    loadDetails()
    return () => { cancelled = true }
  }, [commandItems])

  const validCommands = useMemo(() => {
    return commandItems.filter(item => {
      const key = `${item.addon_id}::${item.item_id}`
      return addonCommands.has(key)
    })
  }, [commandItems, addonCommands])

  if (validCommands.length === 0) return null

  return (
    <div className={cn("flex items-center gap-1", className)}>
      {validCommands.map((item) => {
        const key = `${item.addon_id}::${item.item_id}`
        const details = addonCommands.get(key)
        if (!details) return null

        return (
          <AddonCommandButton
            key={key}
            addonId={item.addon_id}
            command={item.item_id}
            title={details.title}
            icon={details.icon}
          />
        )
      })}
    </div>
  )
}

function AddonCommandButton({ addonId, command, title, icon }: {
  addonId: string
  command: string
  title: string
  icon: string
}) {
  const { showToast } = useToast()
  const [running, setRunning] = useState(false)

  const handleClick = async () => {
    setRunning(true)
    try {
      const { commandApi } = await import('@/lib/api')
      const result = await commandApi.run(command, { addon: addonId })
      if (result.error) {
        showToast({
          title: 'Command failed',
          description: result.error,
          status: 'error',
        })
      }
    } catch (e: any) {
      showToast({
        title: 'Command failed',
        description: e?.message || 'Failed to execute command',
        status: 'error',
      })
    } finally {
      setRunning(false)
    }
  }

  return (
    <Button
      onClick={(e) => { e.stopPropagation(); handleClick() }}
      variant="ghost"
      size="icon-xs"
      title={title}
      disabled={running}
      className={cn(running && "animate-pulse")}
    >
      {icon ? (
        <span className="text-xs">{icon}</span>
      ) : (
        <span className="text-[10px] font-mono">{title.charAt(0)}</span>
      )}
    </Button>
  )
}
