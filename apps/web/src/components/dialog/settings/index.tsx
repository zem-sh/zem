import { useMemo } from 'react'
import { useSettingsStore } from '@/store/settings-store'
import { DialogLayout, type DialogNavItem } from '../dialog-layout'
import { GeneralSettings } from './general'
import { DesktopSettings } from './desktop'
import { isTauri } from '@/lib/platform'
import { KeybindingsSettings } from './keybindings'
import { AboutSettings } from './about'
import { WorkspaceActionPanel } from './workspace-action'
import { WorkspaceCollectionsPanel } from './workspace-collections'
import { PaneMarketplace } from '@/components/pane-marketplace'
import { paneRegistry, useRegisteredPanes } from '@zem-sh/pane'
import { PaneSettingsView } from './pane-settings'

const STATIC_NAV: DialogNavItem[] = [
  { value: 'general', label: 'General' },
  { value: 'panes', label: 'Panes' },
  { value: 'workspace-ui', label: 'Workspace UI' },
  { value: 'workspace-collections', label: 'Workspace Collections' },
  { value: 'keybindings', label: 'Keybindings' },
  { value: 'about', label: 'About' },
]

export function SettingsDialog() {
  const open = useSettingsStore(s => s.settingsOpen)
  const setOpen = useSettingsStore(s => s.setSettingsOpen)
  const tab = useSettingsStore(s => s.settingsTab)
  const setTab = useSettingsStore(s => s.setSettingsTab)

  // Dynamically build nav: static items + ALL panes under a dedicated 'Pane Settings' section
  const registeredPanes = useRegisteredPanes()
  const paneSettingsNav = useMemo(() => {
    return registeredPanes.map(p => ({
      value: `pane-settings:${p.id}`,
      label: p.title,
      section: 'Pane Settings',
    }))
  }, [registeredPanes])

  const settingsNav = useMemo(() => {
    const items = [...STATIC_NAV]
    // Desktop (Tauri) settings only exist inside the desktop shell.
    if (isTauri()) items.splice(1, 0, { value: 'desktop', label: 'Desktop' })
    return [...items, ...paneSettingsNav]
  }, [paneSettingsNav])

  const renderContent = () => {
    // Check if this is a pane settings tab
    if (tab.startsWith('pane-settings:')) {
      const kind = tab.slice('pane-settings:'.length)
      const descriptor = paneRegistry.get(kind)
      if (!descriptor) {
        return (
          <div className="space-y-2">
            <div className="px-3">
              <div className="bg-card p-2 border border-border rounded-xl mb-6">
                <div className="flex flex-col items-center justify-center py-10 text-center">
                  <p className="text-xs text-muted-foreground">This pane is no longer available.</p>
                </div>
              </div>
            </div>
          </div>
        )
      }
      return <PaneSettingsView schema={descriptor.settingsSchema} kind={kind} launchSchema={descriptor.launchSchema} />
    }

    // Static tabs
    switch (tab) {
      case 'general':
        return <GeneralSettings />
      case 'desktop':
        return isTauri() ? <DesktopSettings /> : <GeneralSettings />
      case 'panes':
        return <PaneMarketplace />
      case 'workspace-ui':
        return <WorkspaceActionPanel />
      case 'workspace-collections':
        return <WorkspaceCollectionsPanel />
      case 'keybindings':
        return <KeybindingsSettings />
      case 'about':
        return <AboutSettings />
      default:
        return <GeneralSettings />
    }
  }

  return (
    <DialogLayout
      open={open}
      onOpenChange={setOpen}
      title="Settings"
      navItems={settingsNav}
      activeTab={tab}
      onTabChange={setTab}
    >
      {renderContent()}
    </DialogLayout>
  )
}
