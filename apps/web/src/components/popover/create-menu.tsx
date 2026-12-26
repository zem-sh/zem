import { useState, useCallback, type ReactNode } from 'react'
import { paneRegistry, useRegisteredPanes } from '@zem-sh/pane'
import { useLayoutStore } from '@/store/layout-store'
import { useLaunchPresetStore, type LaunchPreset } from '@/store/launch-preset-store'
import { useConnectionStore } from '@/store/connection-store'
import { useCreateTab } from '@/lib/queries'
import { CreateSessionDialog } from '@/components/dialog/create-session-dialog'
import { File01Icon, Layout01Icon, PlusIcon } from '@hugeicons/core-free-icons'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuGroup,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
} from '@zem-sh/ui'
import { MenuItem, MenuSub } from '@/components/menu-item'
import { PaneMenuItem } from '@/components/pane-menu-item'
import { openPaneVariant, usePaneVariants } from '@/lib/pane-variants'

export function CreateMenu({ size = 'icon-lg', variant = 'ghost', className, icon, tabItem = false }: {
  size?: 'icon-sm' | 'icon-lg'
  /** Button variant, so callers can match the surrounding bar's controls. */
  variant?: 'ghost' | 'outline'
  /** Extra classes for the trigger button, so callers can match their own bar. */
  className?: string
  /** Overrides the default plus glyph. */
  icon?: ReactNode
  /** Marks the trigger as a tab-bar chip so theme title-bar paint lands on it. */
  tabItem?: boolean
}) {
  const [dialogOpen, setDialogOpen] = useState(false)
  const createTab = useCreateTab()

  const sessions = useLayoutStore(s => s.sessions)
  const focusedWs = useLayoutStore(s => s.focusedWs)
  const presets = useLaunchPresetStore(s => s.presets)

  const session = sessions[focusedWs]
  const activeTab = session?.tabs.find(t => t.id === (session.focusedTabId ?? session.tabs[0]?.id)) ?? session?.tabs[0]
  const defaultSessionName = `Untitled ${sessions.length + 1}`
  const allPanes = useRegisteredPanes()
  const variantsByPane = usePaneVariants()

  const handleNewTab = useCallback(async () => {
    if (!session) return
    const tab = await createTab.mutateAsync({ sessionId: session.id, name: 'New Tab' })
    useLayoutStore.getState().selectTab(tab.id)
  }, [session, createTab])

  const handleNewPane = useCallback((kind: string) => {
    window.dispatchEvent(new CustomEvent('pane:new-tile', { detail: { kind } }))
  }, [])

  const handleNewPaneWithPreset = useCallback((preset: LaunchPreset) => {
    window.dispatchEvent(new CustomEvent('pane:new-tile', {
      detail: { kind: preset.kind, params: { launch: preset.params }, name: preset.name },
    }))
  }, [])

  const presetIcon = (kind: string) => paneRegistry.getIcon(kind)

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button size={size} variant={variant} aria-label="New" data-tab-item={tabItem ? '' : undefined} className={className} />}>
          {icon ?? <Icon icon={PlusIcon} strokeWidth={2.5} />}
        </DropdownMenuTrigger>
        <DropdownMenuContent sideOffset={10} align="center" className="w-48">
          <MenuItem
            icon={<Icon icon={File01Icon} size="md" className="shrink-0" />}
            label="New Session..."
            shortcut="⌘⇧N"
            onClick={() => setDialogOpen(true)}
          />
          <DropdownMenuSeparator />
          <MenuItem
            icon={<Icon icon={PlusIcon} size="md" className="shrink-0" />}
            label="New Tab"
            disabled={!session}
            onClick={handleNewTab}
          />
          <MenuSub
            icon={<Icon icon={Layout01Icon} size="md" className="shrink-0" />}
            label="New Pane"
            disabled={!activeTab}
            contentClassName="w-72"
          >
            {allPanes.map(p => {
              const paneId = p.id ?? p.kind
              return (
                <PaneMenuItem
                  key={paneId}
                  pane={p}
                  variants={variantsByPane[paneId]}
                  onSelect={(variant) => {
                    if (variant) openPaneVariant(paneId, variant)
                    else handleNewPane(paneId)
                  }}
                />
              )
            })}
          </MenuSub>
          {presets.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Presets</DropdownMenuLabel>
                {presets.map(preset => {
                  const paneIcon = presetIcon(preset.kind)
                  return (
                    <MenuItem
                      key={preset.id}
                      icon={paneIcon ? <Icon icon={paneIcon} /> : undefined}
                      label={preset.name}
                      disabled={!activeTab}
                      onClick={() => handleNewPaneWithPreset(preset)}
                    />
                  )
                })}
              </DropdownMenuGroup>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <CreateSessionDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        defaultName={defaultSessionName}
      />
    </>
  )
}
