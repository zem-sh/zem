import { useState, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from '@/components/ui/dropdown-menu'
import { Kbd } from '@/components/ui/kbd'
import { paneRegistry } from '@zem/pane'
import { useLayoutStore } from '@/store/layout-store'
import { createProject, createPane, useCreateTab } from '@/lib/queries'
import { CreateProjectDialog } from '@/components/dialog/create-project-dialog'
import { File, FilePlus, Plus, Layout } from '@mynaui/icons-react'

export function CreateMenu() {
  const [dialogOpen, setDialogOpen] = useState(false)
  const createTab = useCreateTab()

  const projects = useLayoutStore(s => s.projects)
  const focusedWs = useLayoutStore(s => s.focusedWs)

  const project = projects[focusedWs]
  const activeTab = project?.tabs.find(t => t.id === (project.focusedTabId ?? project.tabs[0]?.id)) ?? project?.tabs[0]
  const tileCount = activeTab?.columns.length ?? 0
  const defaultProjectName = `Untitled ${projects.length + 1}`
  const allPanes = paneRegistry.getAll()

  const handleQuickProject = useCallback(async () => {
    await createProject(defaultProjectName)
  }, [defaultProjectName])

  const handleNewTab = useCallback(async () => {
    if (!project) return
    const tab = await createTab.mutateAsync({ projectId: project.id, name: 'New Tab' })
    useLayoutStore.getState().selectTab(tab.id)
  }, [project, createTab])

  const handleNewPane = useCallback(async (kind: string) => {
    if (!activeTab || !project) return
    const created = await createPane({
      tab_id: activeTab.id,
      kind,
      name: '',
      width: 0.5,
      height: 1,
      position: tileCount,
      column_idx: tileCount,
      row_idx: 0,
    })
    useLayoutStore.getState().focusNewPane(project.id, String(tileCount), 0, created.id)
  }, [activeTab, project, tileCount])

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button size="icon-lg" variant="ghost" />}>
          <Plus strokeWidth={2.5} />
        </DropdownMenuTrigger>
        <DropdownMenuContent sideOffset={10} align="center" className="w-48">
          <DropdownMenuItem onClick={() => setDialogOpen(true)}>
            <File className="size-3.5 shrink-0" />
            <span className="flex-1">New Project...</span>
            <Kbd>⌘⇧N</Kbd>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={handleQuickProject}>
            <FilePlus className="size-3.5 shrink-0" />
            <span>Quick Project</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={handleNewTab} disabled={!project}>
            <Plus className="size-3.5 shrink-0" />
            <span>New Tab</span>
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger disabled={!activeTab}>
              <Layout className="size-3.5 shrink-0" />
              <span>New Pane</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="min-w-48">
              {allPanes.map(p => {
                const Icon = p.icon
                return (
                  <DropdownMenuItem key={p.kind} onClick={() => handleNewPane(p.kind)}>
                    <Icon className="size-3.5 shrink-0" />
                    <span>{p.title}</span>
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
      <CreateProjectDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        defaultName={defaultProjectName}
      />
    </>
  )
}
