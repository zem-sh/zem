import type { HTMLAttributes, ReactNode, Ref } from 'react'

import { cn } from './cn'

interface PaneWelcomeProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  ref?: Ref<HTMLDivElement>
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  error?: ReactNode
  innerClassName?: string
}

/** Centered welcome / empty-state column for a pane. Panes supply the title,
 *  description, optional actions and body; the host styles the shell. */
export function PaneWelcome({ ref, title, description, actions, error, innerClassName, className, children, ...props }: PaneWelcomeProps) {
  return (
    <div ref={ref} data-slot="pane-welcome" className={cn('h-full overflow-y-auto outline-none', className)} tabIndex={-1} {...props}>
      <div className={cn('flex w-full max-w-md mx-auto flex-col gap-5 px-5 py-8 sm:px-6', innerClassName)}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-semibold leading-tight tracking-tight">{title}</h2>
            {description && <p className="whitespace-nowrap text-xs leading-relaxed text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
        {error && (
          <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive">
            {error}
          </div>
        )}
        <div className="flex min-w-0 flex-col gap-4">{children}</div>
      </div>
    </div>
  )
}

/** Keyboard-hint chip for a pane welcome screen. */
export function PaneWelcomeKbd({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <kbd
      data-slot="pane-welcome-kbd"
      className={cn('inline-flex h-5 min-w-5 items-center justify-center rounded border border-border bg-muted/70 px-1.5 font-mono text-[10px] text-muted-foreground', className)}
      {...props}
    />
  )
}
