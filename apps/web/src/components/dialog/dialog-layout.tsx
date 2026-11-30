import { Fragment } from 'react'
import { Icon, type IconProps } from '@zem-sh/pane'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { LoadingIndicator } from '@/components/loading-indicator'
import { useIsMobile } from '@/hooks/use-mobile'
import { TrafficLights } from '@/components/traffic-lights'
import { cn } from '@/lib/utils'

export interface DialogNavItem {
  value: string
  label: string
  icon?: IconProps['icon']
  section?: string
}

interface DialogLayoutProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  subtitle?: string
  navItems: DialogNavItem[]
  activeTab: string
  onTabChange: (tab: string) => void
  loading?: boolean
  children: React.ReactNode
}

/** Shared two-column shell for all large, navigable dialogs. */
export function DialogLayout({
  open,
  onOpenChange,
  title,
  subtitle,
  navItems,
  activeTab,
  onTabChange,
  loading,
  children,
}: DialogLayoutProps) {
  const isMobile = useIsMobile()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'w-full h-[calc(var(--app-vh)_-_1rem)] overflow-hidden flex p-0 gap-0 bg-secondary',
          // Direction is set from the app breakpoint rather than a `sm:` variant:
          // the popup base already sets `flex-col`, and a media-query override of
          // the same property depends on utility emit order to win.
          isMobile
            ? 'flex-col !top-0 !left-0 !h-[var(--app-vh)] !w-[var(--app-vw)] !max-w-none !translate-x-0 !translate-y-0 !rounded-none'
            : 'flex-row sm:max-w-6xl sm:h-[calc(50vh/var(--app-zoom))]',
        )}
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <div className={cn('flex min-h-0 shrink-0 flex-col bg-background', !isMobile && 'w-60 border-r border-border')}>
          <div className={cn(
            'flex items-center py-3 pl-3 pr-10',
            !isMobile && 'sm:py-4 sm:pr-3',
          )}>
            {/* The mobile dialog is edge-to-edge, so it passes under the native
                window buttons; reserve their area with the shared spacer. */}
            {isMobile && <TrafficLights />}
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold text-foreground truncate">{title}</h2>
              {subtitle && <p className="text-[10px] text-muted-foreground truncate mt-0.5">{subtitle}</p>}
            </div>
          </div>
          <nav
            aria-label={`${title} sections`}
            className={cn(
              'flex min-h-0 gap-1 scrollbar-none',
              isMobile ? 'flex-row overflow-x-auto overscroll-x-contain p-1 touch-pan-x' : 'flex-1 flex-col overflow-y-auto px-2 space-y-1',
            )}
          >
            {navItems.map((item, index) => {
              const previousSection = index > 0 ? navItems[index - 1].section : undefined
              const showSection = item.section && item.section !== previousSection
              return (
                <Fragment key={item.value}>
                  {showSection && (
                    <div className={cn(
                      'px-3 pt-3 pb-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/70',
                      isMobile && 'hidden',
                    )}>
                      {item.section}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => onTabChange(item.value)}
                    aria-current={activeTab === item.value ? 'page' : undefined}
                    className={cn(
                      'shrink-0 whitespace-nowrap rounded-lg p-2.5 text-left text-xs transition-colors cursor-pointer',
                      item.icon && 'flex items-center gap-2',
                      activeTab === item.value
                        ? 'text-foreground font-medium bg-foreground/5'
                        : 'text-muted-foreground hover:text-foreground hover:bg-foreground/5',
                    )}
                  >
                    {item.icon && <Icon icon={item.icon} size="lg" className="shrink-0" aria-hidden="true" />}
                    {item.label}
                  </button>
                </Fragment>
              )
            })}
          </nav>
        </div>
        <div className="min-h-0 flex-1 overflow-auto scrollbar-none">
          {loading ? (
            <div className="flex items-center justify-center h-full"><LoadingIndicator size="lg" /></div>
          ) : children}
        </div>
      </DialogContent>
    </Dialog>
  )
}
