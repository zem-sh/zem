import { useSettingsStore } from '@/store/settings-store'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { GeneralSettings } from './general'
import { TerminalSettingsPage } from './terminal'
import { AddonsSettings } from './addons'
import { KeybindingsSettings } from './keybindings'
import { AboutSettings } from './about'

const settingsNav = [
  { value: 'general', label: 'General' },
  { value: 'terminal', label: 'Terminal' },
  { value: 'addons', label: 'Addons' },
  { value: 'keybindings', label: 'Keybindings' },
  { value: 'about', label: 'About' },
]

export function SettingsDialog() {
  const open = useSettingsStore(s => s.settingsOpen)
  const setOpen = useSettingsStore(s => s.setSettingsOpen)
  const tab = useSettingsStore(s => s.settingsTab)
  const setTab = useSettingsStore(s => s.setSettingsTab)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-6xl h-[50vh] overflow-hidden flex p-0 gap-0 bg-playground">
        <DialogTitle className="sr-only">Settings</DialogTitle>
        <nav className="w-60 shrink-0 border-r border-border flex flex-col gap-1 bg-background">
          <div className="px-3 py-4 border-b border-border">
            <h2 className="text-sm font-semibold text-foreground truncate">Settings</h2>
          </div>
          {settingsNav.map(item => (
            <button
              key={item.value}
              onClick={() => setTab(item.value)}
              className={`text-left text-xs px-3 py-2 rounded-lg transition-colors cursor-pointer ${tab === item.value
                ? 'text-foreground font-medium'
                : 'text-muted-foreground hover:text-foreground'
                }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="flex-1 overflow-auto scrollbar-none p-4">
          {tab === 'general' && <GeneralSettings />}
          {tab === 'terminal' && <TerminalSettingsPage />}
          {tab === 'addons' && <AddonsSettings />}
          {tab === 'keybindings' && <KeybindingsSettings />}
          {tab === 'about' && <AboutSettings />}
        </div>
      </DialogContent>
    </Dialog>
  )
}
