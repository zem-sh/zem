"use client"

// Transitions.dev — Toggle (React, self-contained), adapted to Base UI's
// switch state attributes (data-checked / data-unchecked) and Zem's 13px root.
// Styles are auto-injected once on first import: no extra CSS file needed.
import { useState } from "react"
import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { cn } from './cn'

const __TRANSITION_STYLES = `
:root {
  --toggle-dur: 350ms;
  --toggle-travel: 14.66px;
  --toggle-ov1: 1px;
  --toggle-ov2: 0px;
  --toggle-track: 0ms;
  --toggle-ease: cubic-bezier(0.34, 1.35, 0.64, 1);
}

.t-toggle { transition: background var(--toggle-track) var(--toggle-ease); }
.t-toggle[data-size="default"] { --toggle-travel: 12px; }
.t-toggle[data-size="sm"] { --toggle-travel: 10.66px; }
.t-toggle-thumb { translate: 0 0; will-change: translate; }
.t-toggle[data-checked] .t-toggle-thumb { translate: var(--toggle-travel) 0; }
.t-toggle.is-init[data-checked] .t-toggle-thumb { animation: t-toggle-on var(--toggle-dur) var(--toggle-ease) both; }
.t-toggle.is-init[data-unchecked] .t-toggle-thumb { animation: t-toggle-off var(--toggle-dur) var(--toggle-ease) both; }
@keyframes t-toggle-on {
  0% { translate: 0 0; }
  55% { translate: calc(var(--toggle-travel) + var(--toggle-ov1)) 0; }
  80% { translate: calc(var(--toggle-travel) - var(--toggle-ov2)) 0; }
  100% { translate: var(--toggle-travel) 0; }
}
@keyframes t-toggle-off {
  0% { translate: var(--toggle-travel) 0; }
  55% { translate: calc(0px - var(--toggle-ov1)) 0; }
  80% { translate: var(--toggle-ov2) 0; }
  100% { translate: 0 0; }
}

@media (prefers-reduced-motion: reduce) {
  .t-toggle-thumb { animation: none !important; }
}
`;
if (typeof document !== "undefined" && !document.getElementById("transitions-p27")) {
  const __style = document.createElement("style");
  __style.id = "transitions-p27";
  __style.textContent = __TRANSITION_STYLES;
  document.head.appendChild(__style);
}

function Switch({
  className,
  size = "default",
  onCheckedChange,
  ...props
}: SwitchPrimitive.Root.Props & {
  size?: "sm" | "default"
}) {
  // The Toggle transition skips its off keyframes until the user has touched
  // the switch once, so nothing bounces on initial render.
  const [initialized, setInitialized] = useState(false)

  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "t-toggle peer group/switch relative inline-flex shrink-0 cursor-pointer items-center rounded-full outline-none after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:ring-3 focus-visible:ring-ring/50 data-[size=default]:h-[18px] data-[size=default]:w-[36px] data-[size=sm]:h-[16px] data-[size=sm]:w-[32px] data-checked:bg-primary/80 data-unchecked:bg-black/[0.12] dark:data-unchecked:bg-white/[0.15] data-disabled:cursor-not-allowed data-disabled:opacity-50",
        initialized && "is-init",
        className
      )}
      onCheckedChange={(checked, eventDetails) => {
        setInitialized(true)
        onCheckedChange?.(checked, eventDetails)
      }}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="t-toggle-thumb pointer-events-none absolute block rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.05),0_4px_42px_rgba(0,0,0,0.06)] ring-0 group-data-[size=default]/switch:top-[3px] group-data-[size=default]/switch:left-[3px] group-data-[size=default]/switch:h-[12px] group-data-[size=default]/switch:w-[18px] group-data-[size=sm]/switch:top-[2.67px] group-data-[size=sm]/switch:left-[2.67px] group-data-[size=sm]/switch:h-[10.67px] group-data-[size=sm]/switch:w-[16px]"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
