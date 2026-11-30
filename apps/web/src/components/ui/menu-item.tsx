import type * as React from 'react'
import { MenuItem as PaneMenuItem, MenuSub as PaneMenuSub } from '@zem-sh/pane'
import { useBindingShortcuts } from '@/lib/keybinding-format'

function ResolvedMenuShortcut({ binding, fallback }: { binding: string; fallback?: string }) {
  const shortcuts = useBindingShortcuts()
  return shortcuts.get(binding) || fallback || null
}

type BindingProps = { binding?: string; shortcut?: string }
type MenuItemProps = Omit<React.ComponentProps<typeof PaneMenuItem>, 'shortcut'> & BindingProps
type MenuSubProps = Omit<React.ComponentProps<typeof PaneMenuSub>, 'shortcut'> & BindingProps

// The host owns the live keymap; pane owns all menu rendering and styling.
export function MenuItem({ binding, shortcut, ...props }: MenuItemProps) {
  return <PaneMenuItem {...props} shortcut={binding ? <ResolvedMenuShortcut binding={binding} fallback={shortcut} /> : shortcut} />
}

export function MenuSub({ binding, shortcut, ...props }: MenuSubProps) {
  return <PaneMenuSub {...props} shortcut={binding ? <ResolvedMenuShortcut binding={binding} fallback={shortcut} /> : shortcut} />
}
