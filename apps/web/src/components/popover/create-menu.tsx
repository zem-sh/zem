import { useState, useCallback, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuGroup,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from '@/components/ui/dropdown-menu'
import { Kbd } from '@/components/ui/kbd'
import { paneRegistry, useRegisteredPanes } from '@zem-sh/pane'
import { useLayoutStore } from '@/store/layout-store'
import { useLaunchPresetStore, type LaunchPreset } from '@/store/launch-preset-store'
import { createProject, useCreateTab } from '@/lib/queries'
import { CreateProjectDialog } from '@/components/dialog/create-project-dialog'
import { File, FilePlus, Plus, Layout } from '@mynaui/icons-react'

export function CreateMenu({ size = 'icon-lg', className, icon }: {
  size?: 'icon-sm' | 'icon-lg'
  /** Extra classes for the trigger button, so callers can match their own bar. */
  className?: string
  /** Overrides the default plus glyph. */
  icon?: ReactNode
}) {
  const [dialogOpen, setDialogOpen] = useState(false)
  const createTab = useCreateTab()

  const projects = useLayoutStore(s => s.projects)
  const focusedWs = useLayoutStore(s => s.focusedWs)
  const presets = useLaunchPresetStore(s => s.presets)

  const project = projects[focusedWs]
  const activeTab = project?.tabs.find(t => t.id === (project.focusedTabId ?? project.tabs[0]?.id)) ?? project?.tabs[0]
  const defaultProjectName = `Untitled ${projects.length + 1}`
  const allPanes = useRegisteredPanes()

  const handleQuickProject = useCallback(async () => {
    await createProject(defaultProjectName)
  }, [defaultProjectName])

  const handleNewTab = useCallback(async () => {
    if (!project) return
    const tab = await createTab.mutateAsync({ projectId: project.id, name: 'New Tab' })
    useLayoutStore.getState().selectTab(tab.id)
  }, [project, createTab])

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
        <DropdownMenuTrigger render={<Button size={size} variant="ghost" aria-label="New" className={className} />}>
          {icon ?? <Plus strokeWidth={2.5} />}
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
            <DropdownMenuSubContent className="w-72">
              {allPanes.map(p => (
                <DropdownMenuItem key={p.id} onClick={() => handleNewPane(p.id)} className="py-2">
                  <p.icon className="size-3.5 shrink-0 self-start mt-0.5" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{p.title}</span>
                    {p.description && (
                      <span className="truncate text-xs text-muted-foreground">{p.description}</span>
                    )}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {presets.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Presets</DropdownMenuLabel>
                {presets.map(preset => {
                  const Icon = presetIcon(preset.kind)
                  return (
                    <DropdownMenuItem key={preset.id} onClick={() => handleNewPaneWithPreset(preset)} disabled={!activeTab}>
                      {Icon && <Icon className="size-3.5 shrink-0" />}
                      <span className="truncate">{preset.name}</span>
                    </DropdownMenuItem>
                  )
                })}
              </DropdownMenuGroup>
            </>
          )}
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
