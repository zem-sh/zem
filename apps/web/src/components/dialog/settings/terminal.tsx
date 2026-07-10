import { listBuiltinThemeNames } from '@zem/terminal'
import { useTerminalSettings } from '@zem/terminal-pane'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TerminalSettings } from '@/components/terminal-settings'
import { SettingsSection, SettingsItem } from './shared'

const terminalThemeNames = listBuiltinThemeNames()

export function TerminalSettingsPage() {
  const terminalActiveTheme = useTerminalSettings((s: any) => s.activeTheme)

  return (
    <div className="space-y-2">
      <SettingsSection title="TERMINAL COLORS">
        <SettingsItem label="Color Theme" description="Terminal color scheme">
          <Select value={terminalActiveTheme} onValueChange={(v) => useTerminalSettings.getState().setActiveTheme(v as string)}>
            <SelectTrigger className="w-45">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {terminalThemeNames.map(name => (
                  <SelectItem value={name} key={name}>{name}</SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </SettingsItem>
      </SettingsSection>
      <TerminalSettings />
    </div>
  )
}
