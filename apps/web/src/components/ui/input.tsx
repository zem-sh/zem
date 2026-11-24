import * as React from "react"

import { cn } from "@/lib/utils"

function Input({
  className,
  type,
  startAddon,
  endAddon,
  ...props
}: React.ComponentProps<"input"> & {
  startAddon?: React.ReactNode
  endAddon?: React.ReactNode
}) {
  const input = (
    <input
      type={type}
      data-slot="input"
      autoComplete="nope"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      className={cn(
        "h-8 w-full min-w-0 rounded-lg py-5 text-base transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        startAddon ? "ps-8.5" : "ps-2.5",
        endAddon ? "pe-8.5" : "pe-2.5",
        className
      )}
      {...props}
    />
  )

  if (!startAddon && !endAddon) return input

  return (
    <div className="relative w-full" data-slot="input-container">
      {startAddon && (
        <div
          aria-hidden="true"
          data-slot="input-start-addon"
          className="pointer-events-none absolute inset-y-0 start-2.5 z-10 flex items-center text-muted-foreground [&_svg:not([class*='size-'])]:size-4"
        >
          {startAddon}
        </div>
      )}
      {input}
      {endAddon && (
        <div
          data-slot="input-end-addon"
          className="absolute inset-y-0 end-1.5 flex items-center"
        >
          {endAddon}
        </div>
      )}
    </div>
  )
}

export { Input }
