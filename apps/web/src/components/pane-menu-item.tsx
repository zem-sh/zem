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
  const row = (
    <MenuItem
      icon={<Icon icon={pane.icon} />}
      label={pane.title}
      description={pane.description}
      className={variants?.length ? `pr-9 ${menuRowHoverClass}` : undefined}
      onClick={(e) => {
        e.stopPropagation()
        onSelect()
      }}
    />
  )
  if (!variants?.length) return row
  return (
    <DropdownMenuSub>
      <div className="relative">
        {row}
        <DropdownMenuSubTrigger
          aria-label={`${pane.title} variants`}
          className="absolute right-1 top-1/2 w-auto -translate-y-1/2 gap-0 p-1.5 text-muted-foreground hover:bg-muted-foreground/15 hover:text-foreground data-open:bg-muted-foreground/15 data-open:text-foreground"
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
