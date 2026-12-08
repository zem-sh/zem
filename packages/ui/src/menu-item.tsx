import type * as React from 'react'
import {
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from './dropdown-menu'
import { cn } from './cn'
import {
  menuDescriptionClass,
  menuIconClass,
  menuIconTopClass,
} from './menu-styles'

interface MenuLabelProps {
  icon?: React.ReactNode
  label: React.ReactNode
  description?: string
  shortcut?: React.ReactNode
}

/**
 * Shared row content: leading icon, label (with an optional second line) and a
 * trailing shortcut. Used by every dropdown item and submenu trigger so the
 * layout lives in one place.
 */
function MenuLabel({ icon, label, description, shortcut }: MenuLabelProps) {
  return (
    <>
      {icon && (
        <span className={cn(menuIconClass, description && menuIconTopClass)}>
          {icon}
        </span>
      )}
      {description ? (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">{label}</span>
          <span className={menuDescriptionClass}>{description}</span>
        </span>
      ) : (
        <span className="flex-1 truncate">{label}</span>
      )}
      {shortcut && <DropdownMenuShortcut>{shortcut}</DropdownMenuShortcut>}
    </>
  )
}

type MenuItemProps = Omit<React.ComponentProps<typeof DropdownMenuItem>, 'children'> & {
  icon?: React.ReactNode
  label: React.ReactNode
  /** Optional second line shown under the label. */
  description?: string
  /** Literal shortcut hint, for actions with no registered binding. */
  shortcut?: React.ReactNode
  danger?: boolean
}

/**
 * The single dropdown menu row. Use it anywhere a `DropdownMenuItem` would be
 * rendered, and `MenuSub` for a row that opens a submenu.
 */
export function MenuItem({ icon, label, description, shortcut, danger, variant, className, ...props }: MenuItemProps) {
  return (
    <DropdownMenuItem
      variant={danger ? 'destructive' : variant}
      className={className}
      {...props}
    >
      <MenuLabel icon={icon} label={label} description={description} shortcut={shortcut} />
    </DropdownMenuItem>
  )
}

interface MenuSubProps {
  icon?: React.ReactNode
  label: React.ReactNode
  description?: string
  shortcut?: React.ReactNode
  disabled?: boolean
  className?: string
  contentClassName?: string
  children: React.ReactNode
}

/** A `MenuItem` that opens a submenu instead of running an action. */
export function MenuSub({ icon, label, description, shortcut, disabled, className, contentClassName, children }: MenuSubProps) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger disabled={disabled} className={className}>
        <MenuLabel icon={icon} label={label} description={description} shortcut={shortcut} />
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className={contentClassName}>
        {children}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
