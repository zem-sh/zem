import { createFileRoute, useNavigate, useSearch } from '@tanstack/react-router'
import { useTheme } from '@/components/theme-provider'
import { themes } from '@maal/theme'
import { ArrowLeft, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTilingStore } from '@/store/tiling-store'
import { TerminalSettings } from '@/components/terminal-settings'

export const Route = createFileRoute('/settings')({
  validateSearch: (search: Record<string, unknown>) => ({
    tab: (search.tab as string) || 'general',
  }),
  component: SettingsPage,
})

function SettingsPage() {
  const { tab } = useSearch({ from: Route.id })

  const content = {
    general: <GeneralSettings />,
    keybindings: <KeybindingsSettings />,
    about: <AboutSettings />,
  }[tab as string] || <GeneralSettings />

  return (
    <div className="flex-1 p-2 overflow-auto">
      {content}
    </div>
  )
}

function GeneralSettings() {
  const { theme, setTheme, themeVariant, setThemeVariant } = useTheme()
  const navigate = useNavigate()
  const paddingValue = useTilingStore(s => s.padding)
  const borderRadius = useTilingStore(s => s.borderRadius)

  return (
    <div className="p-2 space-y-2">
      <div className='flex h-9 gap-2'>
        <div className='flex-1 flex gap-2'>
          <Button onClick={() => navigate({ to: '/' })} className='h-full aspect-square border-border border bg-card rounded-xl' variant={"ghost"}>
            <ArrowLeft />
          </Button>
          <h1 className="h-full text-xs flex-1 px-4 bg-card border border-border rounded-xl flex items-center">Settings</h1>
        </div>
        <Button className='h-full aspect-square rounded-xl border border-border bg-card' variant="ghost">
          <RefreshCw />
          <span className='sr-only'>defualt settings</span>
        </Button>
      </div>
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
