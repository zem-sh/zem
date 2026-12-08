import { useMemo } from 'react'
import { InfoIcon, KeyboardIcon, LayoutGridIcon, MonitorIcon, PackageIcon, PaletteIcon, Settings01Icon } from '@hugeicons/core-free-icons'
import { useSettingsStore } from '@/store/settings-store'
import { DialogLayout, type DialogNavItem } from '../dialog-layout'
import { GeneralSettings } from './general'
import { AppearanceSettings } from './appearance'
import { DesktopSettings } from './desktop'
import { isTauri } from '@/lib/platform'
import { KeybindingsSettings } from './keybindings'
import { AboutSettings } from './about'
import { ExtensionsSettings } from './extensions'
import { paneRegistry, useRegisteredPanes } from '@zem-sh/pane'
import { PaneSettings } from './pane'
import { PaneSettingsView } from './pane-settings'

const STATIC_NAV: DialogNavItem[] = [
  { value: 'general', label: 'General', icon: Settings01Icon },
  { value: 'appearance', label: 'Appearance', icon: PaletteIcon },
  { value: 'layout', label: 'Layout', icon: LayoutGridIcon },
  { value: 'extensions', label: 'Extensions', icon: PackageIcon },
  { value: 'keybindings', label: 'Keybindings', icon: KeyboardIcon },
  { value: 'about', label: 'About', icon: InfoIcon },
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
      icon: Array.isArray(p.icon) ? p.icon : LayoutGridIcon,
      section: 'Pane Settings',
    }))
  }, [registeredPanes])

  const settingsNav = useMemo(() => {
    const items = [...STATIC_NAV]
    // Desktop (Tauri) settings only exist inside the desktop shell.
    if (isTauri()) items.splice(1, 0, { value: 'desktop', label: 'Desktop', icon: MonitorIcon })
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
      case 'appearance':
        return <AppearanceSettings />
      case 'layout':
        return <PaneSettings />
      case 'desktop':
        return isTauri() ? <DesktopSettings /> : <GeneralSettings />
      case 'extensions':
        return <ExtensionsSettings onOpenPaneSettings={paneId => setTab(`pane-settings:${paneId}`)} />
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
