import { useTheme } from '@/components/theme-provider'
import { themes } from '@maal/theme'
import { Separator } from '@/components/ui/separator'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTilingStore } from '@/store/tiling-store'
import { TerminalSettings } from '@/components/terminal-settings'
import { useSettingsStore } from '@/store/settings-store'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'

export function SettingsDialog() {
  const open = useSettingsStore(s => s.open)
  const setOpen = useSettingsStore(s => s.setOpen)
  const tab = useSettingsStore(s => s.tab)
  const setTab = useSettingsStore(s => s.setTab)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-200 h-[50vh] overflow-hidden flex flex-col p-0 gap-0 bg-background">
        <DialogTitle className="sr-only">Settings</DialogTitle>
        <Tabs value={tab} onValueChange={setTab} className="flex-1 flex flex-col overflow-hidden p-2">
          <div className="flex items-center justify-between shrink-0">
            <TabsList>
              <TabsTrigger value="general">General</TabsTrigger>
              <TabsTrigger value="keybindings">Keybindings</TabsTrigger>
              <TabsTrigger value="about">About</TabsTrigger>
            </TabsList>
          </div>
          <div className="flex-1 overflow-auto scrollbar-none">
            <TabsContent value="general">
              <GeneralSettings />
            </TabsContent>
            <TabsContent value="keybindings">
              <KeybindingsSettings />
            </TabsContent>
            <TabsContent value="about">
              <AboutSettings />
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}

function GeneralSettings() {
  const { theme, setTheme, themeVariant, setThemeVariant } = useTheme()
  const paddingValue = useTilingStore(s => s.padding)
  const borderRadius = useTilingStore(s => s.borderRadius)

  return (
    <div className="space-y-2">
      <div>
        <h1 className='text-muted-foreground p-3 text-[11px]'>GENERAL</h1>
        <div className='bg-card border border-border p-2 rounded-xl'>
          <div className='flex p-2 justify-between items-center'>
            <div className=''>
              <h2 className="text-xs font-semibold">Theme</h2>
              <span className="text-xs text-muted-foreground">
                Choose how T3 Code looks across the app.
              </span>
            </div>
            <div className="flex gap-3">
              <Select value={theme} onValueChange={(value) => setTheme(value as any)}>
                <SelectTrigger className="w-45">
                  <SelectValue placeholder="Theme" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="light">Light</SelectItem>
                    <SelectItem value="dark">Dark</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>
          <Separator className='my-2' />
          <div className='flex p-2 justify-between items-center'>
            <div className=''>
              <h2 className="text-xs font-semibold">Colors</h2>
              <span className="text-xs text-muted-foreground">
                Choose color styles for to have something.
              </span>
            </div>
            <div className="flex gap-3">
              <Select value={themeVariant} onValueChange={(value) => setThemeVariant(value as any)}>
                <SelectTrigger className="w-45">
                  <SelectValue placeholder="Colors" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {themes.map(t => {
                      const preview = t.colors[theme === 'light' ? 'light' : 'dark']
                      return (
                        <SelectItem
                          value={t.id}
                          key={t.id}
                          onClick={() => setThemeVariant(t.id)}
                        >
                          <div className="flex gap-1">
                            <span
                              className="size-4 rounded-full border border-white/10"
                              style={{ background: preview['--primary'] }}
                            />
                            <span
                              className="size-4 rounded-full border border-white/10"
                              style={{ background: preview['--accent'] }}
                            />
                            <span
                              className="size-4 rounded-full border border-white/10"
                              style={{ background: preview['--background'] }}
                            />
                            <span
                              className="size-4 rounded-full border border-white/10"
                              style={{ background: preview['--muted'] }}
                            />
                          </div>
                          <span className="text-sm font-medium">{t.name}</span>
                        </SelectItem>
                      )
                    })}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          </div>
        </div>
      </div>
      <div>
        <h1 className="text-muted-foreground p-3 text-[11px]">LAYOUT</h1>
        <div className="bg-card border border-border p-2 rounded-xl space-y-3">
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Layout</h2>
              <span className="text-xs text-muted-foreground">Pane spacing density</span>
            </div>
            <Select value={String(paddingValue)} onValueChange={v => useTilingStore.getState().setPadding(Number(v))}>
              <SelectTrigger className="w-45">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="0">Compact</SelectItem>
                  <SelectItem value="2">Normal</SelectItem>
                  <SelectItem value="3">Space</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <Separator className="my-1" />
          <div className="flex p-2 justify-between items-center">
            <div>
              <h2 className="text-xs font-semibold">Border Radius</h2>
              <span className="text-xs text-muted-foreground">Pane corner rounding</span>
            </div>
            <Select value={String(borderRadius)} onValueChange={v => useTilingStore.getState().setBorderRadius(Number(v))}>
              <SelectTrigger className="w-45">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="0">None</SelectItem>
                  <SelectItem value="8">Normal</SelectItem>
                  <SelectItem value="12">Large</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>
      <TerminalSettings />
    </div >
  )
}

function KeybindingsSettings() {
  return (
    <div>
      <h2 className="text-lg font-semibold mb-4">Keybindings</h2>
      <p className="text-muted-foreground">Keybinding settings coming soon.</p>
    </div>
  )
}

function AboutSettings() {
  return (
    <div>
      <h2 className="text-lg font-semibold mb-4">About</h2>
      <p className="text-muted-foreground">Version 0.1.0</p>
    </div>
  )
}
