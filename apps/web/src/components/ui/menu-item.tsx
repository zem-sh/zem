import type * as React from 'react'
import {
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { useBindingShortcuts } from '@/lib/keybinding-format'
import {
  menuDescriptionClass,
  menuIconClass,
  menuIconTopClass,
} from '@/components/ui/menu-styles'

interface MenuLabelProps {
  icon?: React.ReactNode
  label: React.ReactNode
  description?: string
  shortcut?: string
  binding?: string
}

/**
 * Resolves a binding id against the live keymap. Kept as its own component so
 * rows without a binding never subscribe to the registry.
 */
function MenuShortcut({ binding, shortcut }: { binding?: string; shortcut?: string }) {
  if (!binding) {
    return shortcut ? <DropdownMenuShortcut>{shortcut}</DropdownMenuShortcut> : null
  }
  return <ResolvedMenuShortcut binding={binding} fallback={shortcut} />
}

function ResolvedMenuShortcut({ binding, fallback }: { binding: string; fallback?: string }) {
  const shortcuts = useBindingShortcuts()
  const hint = shortcuts.get(binding) || fallback
  return hint ? <DropdownMenuShortcut>{hint}</DropdownMenuShortcut> : null
}

/**
 * Shared row content: leading icon, label (with an optional second line) and a
 * trailing shortcut. Used by every dropdown item and submenu trigger so the
 * layout lives in one place.
 */
function MenuLabel({ icon, label, description, shortcut, binding }: MenuLabelProps) {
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
      <MenuShortcut binding={binding} shortcut={shortcut} />
    </>
  )
}

type MenuItemProps = Omit<React.ComponentProps<typeof DropdownMenuItem>, 'children'> & {
  icon?: React.ReactNode
  label: React.ReactNode
  /** Optional second line shown under the label. */
  description?: string
  /** Literal shortcut hint, for actions with no registered binding. */
  shortcut?: string
  /** Binding id resolved live from the keybinding registry. Takes precedence. */
  binding?: string
  danger?: boolean
}

/**
 * The single dropdown menu row. Use it anywhere a `DropdownMenuItem` would be
 * rendered, and `MenuSub` for a row that opens a submenu.
 */
export function MenuItem({ icon, label, description, shortcut, binding, danger, variant, className, ...props }: MenuItemProps) {
  return (
    <DropdownMenuItem
      variant={danger ? 'destructive' : variant}
      className={className}
      {...props}
    >
      <MenuLabel icon={icon} label={label} description={description} shortcut={shortcut} binding={binding} />
    </DropdownMenuItem>
  )
}

interface MenuSubProps {
  icon?: React.ReactNode
  label: React.ReactNode
  description?: string
  shortcut?: string
  binding?: string
  disabled?: boolean
  className?: string
  contentClassName?: string
  children: React.ReactNode
}

/** A `MenuItem` that opens a submenu instead of running an action. */
export function MenuSub({ icon, label, description, shortcut, binding, disabled, className, contentClassName, children }: MenuSubProps) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger disabled={disabled} className={className}>
        <MenuLabel icon={icon} label={label} description={description} shortcut={shortcut} binding={binding} />
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className={contentClassName}>
        {children}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
