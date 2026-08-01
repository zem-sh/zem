import { Fragment } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { LoadingIndicator } from '@/components/loading-indicator'
import { cn } from '@/lib/utils'

export interface NavItem {
  value: string
  label: string
  section?: string
}

interface SettingsDialogLayoutProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  subtitle?: string
  navItems: NavItem[]
  activeTab: string
  onTabChange: (tab: string) => void
  loading?: boolean
  children: React.ReactNode
}

export function SettingsDialogLayout({
  open,
  onOpenChange,
  title,
  subtitle,
  navItems,
  activeTab,
  onTabChange,
  loading,
  children,
}: SettingsDialogLayoutProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-6xl h-[50vh] overflow-hidden flex p-0 gap-0 bg-secondary">
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <nav className="w-60 shrink-0 border-r border-border flex flex-col gap-1 bg-background overflow-y-auto scrollbar-none">
          <div className="px-3 py-4 border-b border-border">
            <h2 className="text-sm font-semibold text-foreground truncate">{title}</h2>
            {subtitle && (
              <p className="text-[10px] text-muted-foreground truncate mt-0.5">{subtitle}</p>
            )}
          </div>
          {navItems.map((item, i) => {
            const prevSection = i > 0 ? navItems[i - 1].section : undefined
            const showSection = item.section && item.section !== prevSection
            return (
              <Fragment key={item.value}>
                {showSection && (
                  <div className="px-3 pt-3 pb-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/70">
                    {item.section}
                  </div>
                )}
                <button
                  onClick={() => onTabChange(item.value)}
                  className={cn(
                    "text-left text-xs px-3 py-2 rounded-lg transition-colors cursor-pointer",
                    activeTab === item.value
                      ? "text-foreground font-medium"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {item.label}
                </button>
              </Fragment>
            )
          })}
        </nav>
        <div className="flex-1 overflow-auto scrollbar-none">
          {loading ? (
            <div className="flex items-center justify-center h-full">
              <LoadingIndicator size="lg" />
            </div>
          ) : (
            children
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
