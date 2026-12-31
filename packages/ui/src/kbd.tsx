import { cn } from './cn'

function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm bg-input/30 px-1 font-sans text-[0.625rem] font-medium text-muted-foreground select-none in-data-[slot=tooltip-content]:bg-background/20 in-data-[slot=tooltip-content]:text-background dark:in-data-[slot=tooltip-content]:bg-background/10 [&_svg:not([class*='size-'])]:size-3",
        className
      )}
      {...props}
    />
  )
}

function KbdGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <kbd
      data-slot="kbd-group"
      className={cn("inline-flex items-center gap-1 p-0.25", className)}
      {...props}
    />
  )
}

/** What `formatShortcut` and friends put between the chords of a sequence. */
const CHORD_SEPARATOR = ' › '

/**
 * Render a formatted shortcut ("⌃A › D › D") as one `Kbd` per chord. Anything
 * that is not a string is passed through, so a caller can hand over a node it
 * already built.
 */
function ShortcutKeys({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  if (typeof children !== 'string') return <>{children}</>
  const chords = children.split(CHORD_SEPARATOR).filter(Boolean)
  if (chords.length === 0) return null
  return (
    <KbdGroup className={className}>
      {chords.map((chord, i) => (
        <Kbd key={i}>{chord}</Kbd>
      ))}
    </KbdGroup>
  )
}

export { Kbd, KbdGroup, ShortcutKeys }
