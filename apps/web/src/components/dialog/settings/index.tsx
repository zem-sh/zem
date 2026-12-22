import { useMemo } from 'react'
import { InfoIcon, KeyboardIcon, LayoutGridIcon, MonitorIcon, PackageIcon, PaletteIcon, Settings01Icon } from '@hugeicons/core-free-icons'
import { useSettingsStore } from '@/store/settings-store'
import { DialogLayout, type DialogNavItem } from '../dialog-layout'
import { DialogSection } from '../shared'
import { GeneralSettings } from './general'
import { AppearanceSettings } from './appearance'
import { DesktopSettings } from './desktop'
import { isTauri } from '@/lib/platform'
import { KeybindingsSettings } from './keybindings'
import { AboutSettings } from './about'
import { ExtensionsSettings } from './extensions'
import { paneRegistry, useRegisteredPanes } from '@zem-sh/pane'
import { useRegistrySnapshot } from '@zem-sh/keybinding'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { PaneSettings } from './pane'
import { PaneSettingsView } from './pane-settings'
import { SETTINGS_SEARCH_ITEMS, buildKeybindingSearchItems, buildPaneSearchItems } from './search'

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
      icon: p.icon,
      section: 'Pane Settings',
    }))
  }, [registeredPanes])

  const settingsNav = useMemo(() => {
    const items = [...STATIC_NAV]
    // Desktop (Tauri) settings only exist inside the desktop shell.
    if (isTauri()) items.splice(1, 0, { value: 'desktop', label: 'Desktop', icon: MonitorIcon })
    return [...items, ...paneSettingsNav]
  }, [paneSettingsNav])

  const { bindings } = useRegistrySnapshot(getKeybindingEngine().registry)
  const searchItems = useMemo(() => {
    const availableTabs = new Set(settingsNav.map(item => item.value))
    return [
      ...SETTINGS_SEARCH_ITEMS,
      ...buildPaneSearchItems(registeredPanes),
      ...buildKeybindingSearchItems(bindings),
    ].filter(item => availableTabs.has(item.tab))
  }, [settingsNav, registeredPanes, bindings])

  const renderContent = () => {
    // Check if this is a pane settings tab
    if (tab.startsWith('pane-settings:')) {
      const kind = tab.slice('pane-settings:'.length)
      const descriptor = paneRegistry.get(kind)
      if (!descriptor) {
        return (
          <DialogSection title="PANE SETTINGS" firstSection>
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <p className="text-xs text-muted-foreground">This pane is no longer available.</p>
            </div>
          </DialogSection>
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
      searchItems={searchItems}
      searchPlaceholder="Search settings..."
      className="sm:h-[calc(70vh/var(--app-zoom))]"
    >
      {renderContent()}
    </DialogLayout>
  )
}
