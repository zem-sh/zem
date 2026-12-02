import { useMemo, type CSSProperties } from 'react'
import { cn } from '@/lib/utils'
import { resolveThemeVars, type ThemeDefinition } from '@/lib/theme'

interface ThemePreviewProps {
  theme: ThemeDefinition
  className?: string
}

/**
 * A miniature of the app — sidebar, tab strip, a split of two panes and a
 * terminal prompt — painted entirely with the theme's own CSS variables.
 * Every surface in Zem reads those variables, so setting them on the wrapper
 * reproduces the real colors without duplicating any palette.
 */
export function ThemePreview({ theme, className }: ThemePreviewProps) {
  const style = useMemo(() => resolveThemeVars(theme) as CSSProperties, [theme])
  return (
    <div
      aria-hidden
      style={style}
      className={cn(
        'relative w-full aspect-[16/10] overflow-hidden rounded-lg border border-border bg-background text-foreground',
        className,
      )}
    >
      {/* Sidebar */}
      <div className="absolute inset-y-0 left-0 flex w-[26%] flex-col gap-1.5 border-r border-sidebar-border bg-sidebar p-2">
        <div className="mb-1 h-1.5 w-1/2 rounded-full bg-sidebar-foreground/80" />
        {[70, 55, 62].map((w, i) => (
          <div
            key={w}
            className={cn(
              'h-1.5 rounded-full',
              i === 0 ? 'bg-sidebar-row-selected' : 'bg-sidebar-muted-foreground/50',
            )}
            style={{ width: `${w}%` }}
          />
        ))}
        <div className="mt-auto h-px bg-sidebar-border" />
        <div className="h-1.5 w-2/3 rounded-full bg-sidebar-muted-foreground/60" />
      </div>

      {/* Main area */}
      <div className="absolute inset-y-0 right-0 flex w-[74%] flex-col">
        {/* Tab strip */}
        <div className="flex h-[16%] items-end gap-1 border-b border-border bg-secondary px-1.5 pb-0">
          <div className="flex h-[82%] items-center gap-1 rounded-t-md border border-b-0 border-border bg-pane px-1.5">
            <span className="h-1.5 w-6 rounded-full bg-foreground/80" />
          </div>
          <div className="flex h-[82%] items-center px-1.5">
            <span className="h-1.5 w-5 rounded-full bg-muted-foreground/70" />
          </div>
        </div>

        {/* Split panes */}
        <div className="flex min-h-0 flex-1 gap-px bg-border p-px">
          <div className="flex flex-1 flex-col gap-1 bg-term-background p-2">
            <div className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              <span className="h-1.5 w-1/2 rounded-full bg-term-foreground/85" />
            </div>
            <span className="h-1.5 w-2/3 rounded-full bg-term-foreground/45" />
            <span className="h-1.5 w-5/6 rounded-full bg-term-foreground/45" />
            <div className="mt-auto flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-term-cursor" />
              <span className="h-1.5 w-1/3 rounded-full bg-primary/80" />
            </div>
          </div>
          <div className="flex flex-1 flex-col gap-1 bg-term-background p-2">
            <span className="h-1.5 w-3/4 rounded-full bg-term-foreground/45" />
            <span className="h-1.5 w-1/2 rounded-full bg-term-foreground/45" />
            <span className="h-1.5 w-2/3 rounded-full bg-term-foreground/45" />
            <span className="h-1.5 w-1/4 rounded-full bg-destructive/80" />
          </div>
        </div>
      </div>
    </div>
  )
}
