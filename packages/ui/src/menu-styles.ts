/**
 * Shared visual spec for a menu row, used by both the custom context menu and
 * the Base UI dropdown menus so every menu in the app looks the same.
 */
export const menuRowClass =
  "relative flex w-full cursor-default select-none items-center gap-2 rounded-md p-2 text-left text-sm outline-hidden"

/** Hover state for plain (non-primitive) rows, matching the dropdown rows. */
export const menuRowHoverClass = "hover:bg-muted-foreground/15 hover:text-foreground"

/** Focus/hover state for primitive-driven rows (dropdown menus). */
export const menuRowFocusClass = "focus:bg-muted-foreground/15 focus:text-foreground"

export const menuIconClass = "flex size-3.5 shrink-0 items-center justify-center [&_svg]:size-3.5"
export const menuIconTopClass = "self-start mt-0.5"
export const menuShortcutClass = "ml-auto text-[10px] text-muted-foreground"
export const menuDescriptionClass = "truncate text-[10px] text-muted-foreground/80"
export const menuChevronClass = "size-3 shrink-0"
export const menuSeparatorClass = "mx-1 my-1 h-px bg-card-foreground/10"

/** Shared floating surface for dropdown and context menus. */
export const menuSurfaceClass =
  "select-none rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
