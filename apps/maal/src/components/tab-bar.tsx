import { useState, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSensor, useSensors, PointerSensor } from '@dnd-kit/core'
import { cn } from '@/lib/utils'
import { useTilingStore, type Tab } from '@/store/tiling-store'
import { tabApi } from '@/lib/api'
import { useCreateTab, useDeleteTab } from '@/lib/queries'
import { Button } from './ui/button'
import { Sortable, SortableContent, SortableItem } from './ui/sortable'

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
  const selectTab = useTilingStore(s => s.selectTab)
  const createTab = useCreateTab()
  const deleteTab = useDeleteTab()
  const qc = useQueryClient()

  const [renamingId, setRenamingId] = useState<number | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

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
    <div className="flex bg-playground  justify-between items-center gap-0.5 px-1 pt-1">
      <div className='flex'>
        <Sortable
          value={tabs}
          getItemValue={(t) => t.id}
          orientation="horizontal"
          sensors={sensors}
          onValueChange={(newTabs) => {
            useTilingStore.setState(s => ({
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
                  className={cn(
                    'px-2.5 py-1 text-start border border-border shadow-lg w-52 text-sm rounded-sm transition-colors',
                    tab.id === focusedTabId
                      ? 'bg-card text-foreground'
                      : 'text-muted-foreground hover:text-foreground bg-card/80',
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
                  onClick={(e) => { e.stopPropagation(); deleteTab.mutate(tab.id) }}
                  className="absolute right-1 top-1/2 -translate-y-1/2 opacity-0 group-hover/tab:opacity-100 p-0.5 rounded hover:bg-destructive/20 hover:text-destructive text-muted-foreground transition-opacity"
                >
                  <svg className="size-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M18 6 6 18" /><path d="m6 6 12 12" />
                  </svg>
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
          +
        </Button>
      </div>
      <Button
        onClick={(e) => { e.stopPropagation(); onToggleMode() }}
        title={modeLabel}
        variant="ghost"
        size={"icon-sm"}
      >
        {modeLabel === 'Float tab bar' ? '↘' : '↙'}
      </Button>
    </div>
  )
}

export function TabBar({ workspaceId, tabs, focusedTabId, mode, hovered, onHoverChange }: TabBarProps) {
  const toggleTabBarMode = useTilingStore(s => s.toggleTabBarMode)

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
        className="transition-transform duration-200 ease-out"
        style={{ transform: hovered ? 'translateY(0)' : 'translateY(-100%)' }}
      >
        <TabBarContent
          tabs={tabs}
          focusedTabId={focusedTabId}
          workspaceId={workspaceId}
          onToggleMode={toggleTabBarMode}
          modeLabel="Pin tab bar"
        />
        <div
          className="h-12 w-full bg-linear-to-b from-playground to-transparent pointer-events-none"
        />
      </div>
    </div>
  )
}
