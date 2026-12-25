import { useState } from "react";
import { cn } from "@/lib/utils";

// ── Styles ──────────────────────────────────────────────
// Auto-injected on first import. Idempotent (guarded by
// the element id) and SSR-safe (no-ops without document).
const __TRANSITION_STYLES = `
:root {
  --acc-expand: 250ms;
  --acc-collapse: 250ms;
  --acc-ease: cubic-bezier(0.22, 1, 0.36, 1);
}

/* Keep only structural resets here: this <style> is injected unlayered, so
   it beats Tailwind utility classes. Padding and background belong to
   triggerClassName, otherwise spacing utilities on the trigger are ignored. */
.t-acc-head {
  display: flex;
  align-items: center;
  width: 100%;
  cursor: pointer;
}

/* grid-template-rows 0fr → 1fr gives a clean height animation
   with no JS measurement; the inner element clips overflow. */
.t-acc-panel {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows var(--acc-collapse) var(--acc-ease);
}
.t-acc[data-open="true"] .t-acc-panel {
  grid-template-rows: 1fr;
  transition: grid-template-rows var(--acc-expand) var(--acc-ease);
}
.t-acc-panel-inner {
  overflow: hidden;
  opacity: 0;
  filter: blur(2px);
  transition:
    opacity var(--acc-collapse) var(--acc-ease),
    filter var(--acc-collapse) var(--acc-ease);
}
.t-acc[data-open="true"] .t-acc-panel-inner {
  opacity: 1;
  filter: blur(0);
  transition:
    opacity var(--acc-expand) var(--acc-ease),
    filter var(--acc-expand) var(--acc-ease);
}

@media (prefers-reduced-motion: reduce) {
  .t-acc-panel, .t-acc-panel-inner {
    transition: none !important;
  }
}
`;
if (typeof document !== "undefined" && !document.getElementById("transitions-p21")) {
  const __style = document.createElement("style");
  __style.id = "transitions-p21";
  __style.textContent = __TRANSITION_STYLES;
  document.head.appendChild(__style);
}

export interface AccordionProps {
  title: React.ReactNode
  children: React.ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  className?: string
  triggerClassName?: string
  contentClassName?: string
  /** Keep the header inert; only explicit controls (e.g. a chevron button)
   *  change the open state. Used where the header itself is a selection row. */
  disableHeaderToggle?: boolean
}

export function Accordion({
  title,
  children,
  open: controlledOpen,
  onOpenChange,
  className,
  triggerClassName,
  contentClassName,
  disableHeaderToggle = false,
}: AccordionProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = onOpenChange ?? setInternalOpen;

  return (
    <div className={cn("t-acc", className)} data-open={open ? "true" : "false"}>
      <div
        className={cn("t-acc-head", triggerClassName)}
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={(e) => {
          if (disableHeaderToggle) return
          if ((e.target as HTMLElement).closest('button, [data-slot="popover-trigger"]')) return
          setOpen(!open)
        }}
        onKeyDown={(e) => {
          if (disableHeaderToggle) return
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            setOpen(!open)
          }
        }}
      >
        {title}
      </div>
      <div className={cn("t-acc-panel", contentClassName)}>
        <div className="t-acc-panel-inner">{children}</div>
      </div>
    </div>
  );
}
