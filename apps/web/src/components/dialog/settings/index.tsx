import { useSettingsStore } from '@/store/settings-store'
import { SettingsDialogLayout } from '../settings-dialog-layout'
import { GeneralSettings } from './general'
import { TerminalSettingsPage } from './terminal'
import { KeybindingsSettings } from './keybindings'
import { AboutSettings } from './about'
import { WorkspaceActionPositionsPanel } from './workspace-action-positions'
import { WorkspaceCollectionsPanel } from './workspace-collections'

const settingsNav = [
  { value: 'general', label: 'General' },
  { value: 'terminal', label: 'Terminal' },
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

  return (
    <SettingsDialogLayout
      open={open}
      onOpenChange={setOpen}
      title="Settings"
      navItems={settingsNav}
      activeTab={tab}
      onTabChange={setTab}
    >
      {tab === 'general' && <GeneralSettings />}
      {tab === 'terminal' && <TerminalSettingsPage />}
      {tab === 'workspace-ui' && <WorkspaceActionPositionsPanel />}
      {tab === 'workspace-collections' && <WorkspaceCollectionsPanel />}
      {tab === 'keybindings' && <KeybindingsSettings />}
      {tab === 'about' && <AboutSettings />}
    </SettingsDialogLayout>
  )
}
