import { paneRegistry, type PaneComponentProps } from '@maal/pane'
import './styles.css'

export function EmptyPane({ }: PaneComponentProps) {
  return (
    <div className="w-full h-full flex items-center justify-center bg-card text-muted-foreground rounded-lg border border-border text-sm font-medium">
      Empty Pane 2
    </div>
  )
}

export function registerEmptyPane(): void {
  paneRegistry.register({
    kind: 'empty',
    title: 'Empty',
    icon: () => <svg width={12} height={12}></svg>,
    component: EmptyPane,
    registerKeyboardShortcuts() {
      return [
        {
          key: 'm',
          meta: true,
          description: 'New Empty pane',
          action: () => {
            window.dispatchEvent(new CustomEvent('pane:new-tile', { detail: { kind: 'empty' } }))
          },
        },
      ]
    },
  })
}
