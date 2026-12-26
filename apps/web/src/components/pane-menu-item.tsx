import { useRef } from 'react'
import type { PaneDescriptor } from '@zem-sh/pane'
import { DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, Icon, menuRowHoverClass } from '@zem-sh/ui'
import type { AddonPaneVariant } from '@/lib/api'
import { renderIconOrEmoji } from '@/lib/pane-icons'
import { MenuItem } from '@/components/menu-item'

/**
 * A pane row in a creation menu. Clicking the row creates the plain pane; when
 * the pane declares variants, a chevron on the right edge opens the variant
 * submenu on hover, leaving the rest of the row untouched.
 */
export function PaneMenuItem({
  pane,
  variants,
  onSelect,
}: {
  pane: PaneDescriptor
  variants?: AddonPaneVariant[]
  /** Receives the picked variant, or undefined when the plain pane was chosen. */
  onSelect: (variant?: AddonPaneVariant) => void
}) {
  const rowRef = useRef<HTMLDivElement>(null)
  const row = (
    <MenuItem
      icon={<Icon icon={pane.icon} />}
      label={pane.title}
      description={pane.description}
      className={variants?.length ? `pr-9 ${menuRowHoverClass} group-hover/pane-menu-row:bg-muted-foreground/15 group-hover/pane-menu-row:text-foreground` : undefined}
      onClick={(e) => {
        e.stopPropagation()
        onSelect()
      }}
    />
  )
  if (!variants?.length) return row

  const setRowHighlight = (on: boolean) => {
    const item = rowRef.current?.querySelector('[data-slot="dropdown-menu-item"]')
    if (!(item instanceof HTMLElement)) return
    if (on) item.setAttribute('data-highlighted', '')
    else item.removeAttribute('data-highlighted')
  }

  return (
    <DropdownMenuSub>
      <div
        ref={rowRef}
        className="group/pane-menu-row relative"
        onMouseEnter={() => setRowHighlight(true)}
        onMouseLeave={() => {
          requestAnimationFrame(() => {
            const root = rowRef.current
            if (!root || root.matches(':hover') || root.querySelector('[data-popup-open]')) return
            setRowHighlight(false)
          })
        }}
      >
        {row}
        <DropdownMenuSubTrigger
          data-pane-menu-chevron=""
          aria-label={`${pane.title} variants`}
          className="absolute right-1 top-1/2 w-auto -translate-y-1/2 gap-0 bg-transparent p-1.5 text-muted-foreground shadow-none hover:bg-transparent hover:text-foreground focus:bg-transparent data-highlighted:bg-transparent data-highlighted:text-foreground data-popup-open:bg-transparent data-popup-open:text-foreground"
        />
      </div>
      <DropdownMenuSubContent className="w-60">
        {variants.map(variant => (
          <MenuItem
            key={variant.id}
            icon={variant.icon
              ? renderIconOrEmoji(variant.icon, pane.icon)
              : <Icon icon={pane.icon} />}
            label={variant.title}
            description={variant.description || undefined}
            onClick={(e) => {
              e.stopPropagation()
              onSelect(variant)
            }}
          />
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
