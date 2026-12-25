import { useSettingsStore } from '@/store/settings-store'
import { Button } from '@zem-sh/ui'
import { DialogSection } from '../shared'

export function AboutSettings() {
  const setSettingsOpen = useSettingsStore(s => s.setSettingsOpen)

  const showOnboarding = () => {
    setSettingsOpen(false)
    window.dispatchEvent(new CustomEvent('show-onboarding'))
  }

  return (
    <DialogSection title="ABOUT" itemId="settings-about" firstSection>
      <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
        <img
          src="/icon-192.png"
          alt="ZeM app icon"
          width={80}
          height={80}
          className="size-20 object-contain"
        />
        <h2 className="mt-5 text-2xl font-semibold tracking-tight">ZeM</h2>
        <p className="mt-1 text-xs text-muted-foreground">Version 0.1.0</p>
        <p className="mt-4 text-sm text-muted-foreground">
          Your remote dev environment, pane by pane.
        </p>
        <div className="mt-6 flex items-center gap-5 text-xs">
          <a
            href="https://zem.sh"
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-ring"
          >
            zem.sh
          </a>
          <a
            href="https://github.com/zem-sh/zem"
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-ring"
          >
            GitHub
          </a>
        </div>
        <div data-dialog-item="settings-about-onboarding" className="mt-6">
          <Button type="button" variant="outline" onClick={showOnboarding}>
            Show onboarding
          </Button>
        </div>
      </div>
    </DialogSection>
  )
}
