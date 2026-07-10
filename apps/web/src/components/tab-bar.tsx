import { useState, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSensor, useSensors, PointerSensor } from '@dnd-kit/core'
import { cn } from '@/lib/utils'
import { useLayoutStore, type Tab } from '@/store/layout-store'
import { useSettingsStore } from '@/store/settings-store'
import { tabApi } from '@/lib/api'
import { useCreateTab, useDeleteTab } from '@/lib/queries'
import { useSidebar } from './ui/sidebar'
import { Button } from './ui/button'
import { Sortable, SortableContent, SortableItem } from './ui/sortable'
import { ChevronDown, ChevronUp, Plus, X } from '@mynaui/icons-react'
import { TrafficLights } from './traffic-lights'
import { shouldSkipLastTabConfirm } from '@/lib/confirm-dialog'
import { useDialogStore } from '@/store/dialog-store'
import { useContextMenuStore } from '@/store/context-menu-store'

interface TabBarProps {
  workspaceId: number
  tabs: Tab[]
  focusedTabId?: number | null
  mode: 'normal' | 'floating'
  hovered: boolean
  onHoverChange: (hovered: boolean) => void
}

function TabBarContent({ tabs, focusedTabId, workspaceId, onToggleMode, modeLabel }: {
  tabs: Tab[]
  focusedTabId?: number | null
  workspaceId: number
  onToggleMode: () => void
  modeLabel: string
}) {
  const selectTab = useLayoutStore(s => s.selectTab)
  const createTab = useCreateTab()
  const deleteTab = useDeleteTab()
  const qc = useQueryClient()
  const { sidebarSide, } = useSidebar()
  const showTrafficLights = sidebarSide === 'right'

  const [renamingId, setRenamingId] = useState<number | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const { paneBackgroundColor } = useSettingsStore()
  const inputRef = useRef<HTMLInputElement>(null)
  const showConfirm = useDialogStore(s => s.showConfirm)

  const showTabContextMenu = (e: React.MouseEvent, tab: Tab) => {
    e.preventDefault()
    e.stopPropagation()

    const items = [
      {
        type: 'item' as const,
        label: 'Rename',
        onClick: () => startRename(tab),
      },
      {
        type: 'item' as const,
        label: 'New Tab',
        onClick: () => createTab.mutate({ workspaceId, name: 'New Tab' }),
      },
      { type: 'separator' as const },
      {
        type: 'item' as const,
        label: 'Close Tab',
        danger: true,
        onClick: async () => {
          const ws = useLayoutStore.getState().workspaces.find(w => w.id === workspaceId)
          if (ws && ws.tabs.length === 1 && !shouldSkipLastTabConfirm()) {
            const confirmed = await showConfirm({
              title: 'Delete Workspace',
              message: `This will delete the workspace "${ws.name}" and all its contents. Continue?`
            })
            if (confirmed) deleteTab.mutate(tab.id)
          } else {
            deleteTab.mutate(tab.id)
          }
        },
      },
    ]

    useContextMenuStore.getState().show(e.clientX, e.clientY, items)
  }

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    })
  )

  const startRename = (tab: Tab) => {
    setRenamingId(tab.id)
    setRenameValue(tab.name)
    setTimeout(() => inputRef.current?.select(), 0)
  }

  const commitRename = () => {
    if (renamingId != null && renameValue.trim()) {
      tabApi.update(renamingId, renameValue.trim()).then(() => {
        qc.invalidateQueries({ queryKey: ['tabs', workspaceId] })
      })
    }
    setRenamingId(null)
  }

  return (
    <div
      className="flex pr-2.5 py-2  items-center gap-0.5">
      {showTrafficLights && (
        <div className='mx-2'>
          <TrafficLights />
        </div>
      )}
      <div
        data-tauri-drag-region
        className='flex-1 flex justify-between items-center'>
        <div className='flex'>
          <Sortable
            value={tabs}
            getItemValue={(t) => t.id}
            orientation="horizontal"
            sensors={sensors}
            onValueChange={(newTabs) => {
              useLayoutStore.setState(s => ({
                workspaces: s.workspaces.map(ws =>
                  ws.id === workspaceId
                    ? { ...ws, tabs: newTabs }
                    : ws
                ),
              }))
              Promise.all(
                newTabs.map((tab, idx) => tabApi.update(tab.id, undefined, undefined, idx))
              ).then(() => {
                qc.invalidateQueries({ queryKey: ['tabs', workspaceId] })
              })
            }}
          >
            <SortableContent className="flex items-center gap-2">
              {tabs.map(tab => (
                <SortableItem key={tab.id} value={tab.id} asHandle className="relative group/tab data-[dragging]:z-50 data-[dragging]:opacity-100">
                  <button
                    onClick={(e) => { e.stopPropagation(); selectTab(tab.id) }}
                    onContextMenu={(e) => showTabContextMenu(e, tab)}
                    style={{
                      backgroundColor: paneBackgroundColor
                    }}
                    className={cn(
                      'px-2.5 py-1 text-start border border-border shadow-lg w-52 text-sm rounded-md transition-colors',
                      tab.id === focusedTabId
                        ? `text-foreground`
                        : 'text-muted-foreground hover:text-foreground opacity-75',
                    )}
                  >
                    {renamingId === tab.id ? (
                      <input
                        ref={inputRef}
                        value={renameValue}
                        onChange={e => setRenameValue(e.target.value)}
                        onBlur={commitRename}
                        onKeyDown={e => {
                          if (e.key === 'Enter') commitRename()
                          if (e.key === 'Escape') setRenamingId(null)
                        }}
                        onClick={e => e.stopPropagation()}
                        className="w-full bg-transparent outline-none"
                      />
                    ) : (
                      <span
                        onDoubleClick={(e) => { e.stopPropagation(); startRename(tab) }}
                      >
                        {tab.name}
                      </span>
                    )}
                  </button>
                  <button
                    onClick={async (e) => {
                      e.stopPropagation()
                      const ws = useLayoutStore.getState().workspaces.find(w => w.id === workspaceId)
                      if (ws && ws.tabs.length === 1 && !shouldSkipLastTabConfirm()) {
                        const confirmed = await showConfirm({
                          title: 'Delete Workspace',
                          message: `This will delete the workspace "${ws.name}" and all its contents. Continue?`
                        })
                        if (confirmed) deleteTab.mutate(tab.id)
                      } else {
                        deleteTab.mutate(tab.id)
                      }
                    }}
                    className="absolute right-1 top-1/2 -translate-y-1/2 opacity-0 group-hover/tab:opacity-100 p-0.5 rounded hover:text-destructive text-muted-foreground transition-opacity"
                  >
                    <X className='size-4' />
                  </button>
                </SortableItem>
              ))}
            </SortableContent>
          </Sortable>
          <Button
            onClick={(e) => { e.stopPropagation(); createTab.mutate({ workspaceId, name: 'New Tab' }) }}
            variant="ghost"
            size={"icon-sm"}
          >
            <Plus />
          </Button>
        </div>
        <div className='flex items-center'>
          <Button
            onClick={(e) => { e.stopPropagation(); onToggleMode() }}
            title={modeLabel}
            variant="ghost"
            size={"icon-xs"}
          >
            {modeLabel === 'Float tab bar' ? <ChevronUp /> : <ChevronDown />}
          </Button>
        </div>
      </div>
    </div>
  )
}

export function TabBar({ workspaceId, tabs, focusedTabId, mode, hovered, onHoverChange }: TabBarProps) {
  const toggleTabBarMode = useSettingsStore(s => s.toggleTabBarMode)

  if (mode === 'normal') {
    return (
      <TabBarContent
        tabs={tabs}
        focusedTabId={focusedTabId}
        workspaceId={workspaceId}
        onToggleMode={toggleTabBarMode}
        modeLabel="Float tab bar"
      />
    )
  }

  return (
    <div
      className="absolute top-0 left-0 right-0 z-20"
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
    >
      <div
        className="transition-transform bg-background duration-200 px-2 pt-2 ease-out"
        style={{ transform: hovered ? 'translateY(0)' : 'translateY(-100%)' }}
      >
        <TabBarContent
          tabs={tabs}
          focusedTabId={focusedTabId}
          workspaceId={workspaceId}
          onToggleMode={toggleTabBarMode}
          modeLabel="Pin tab bar"
        />
      </div>
    </div>
  )
}
