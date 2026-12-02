import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { useContextMenuStore, type ContextMenuItem, type ContextMenuEntry } from '@/store/context-menu-store'
import { HugeiconsIcon } from '@hugeicons/react'
import { ChevronRightIcon } from '@hugeicons/core-free-icons'
import { cn } from '@/lib/utils'
import { useBindingShortcuts } from '@/lib/keybinding-format'
import {
  menuChevronClass,
  menuDescriptionClass,
  menuIconClass,
  menuIconTopClass,
  menuRowActiveClass,
  menuRowClass,
  menuSeparatorClass,
  menuShortcutClass,
} from '@zem-sh/pane'

/** Binding id → formatted shortcut, resolved once per registry snapshot. */
type ShortcutMap = Map<string, string>

interface MenuContext {
  onClose: () => void
  hoveredLabel: string | null
  onHover: (label: string | null) => void
  shortcuts: ShortcutMap
}

/**
 * The single row used by every context menu entry, whether it runs an action or
 * opens a submenu. Submenus are just rows with `children`: hovering opens the
 * nested panel, clicking does nothing.
 */
function ContextMenuRow({ item, ctx }: { item: ContextMenuItem; ctx: MenuContext }) {
  const [submenuOpen, setSubmenuOpen] = useState(false)
  const hasChildren = !!item.children?.length
  const shortcut = item.binding ? ctx.shortcuts.get(item.binding) : item.shortcut

  return (
    <div
      className="relative"
      onMouseEnter={() => {
        if (hasChildren) setSubmenuOpen(true)
        ctx.onHover(item.label)
      }}
      onMouseLeave={() => {
        if (hasChildren) setSubmenuOpen(false)
        ctx.onHover(null)
      }}
    >
      <div className="relative flex items-center">
        {ctx.hoveredLabel === item.label && (
          <motion.div
            layoutId="context-menu-indicator"
            className={cn("absolute inset-0 rounded-md", menuRowActiveClass)}
            transition={{ type: "spring", stiffness: 500, damping: 35 }}
          />
        )}
        <button
          type="button"
          className={cn(
            menuRowClass,
            "z-10",
            item.danger && "text-destructive",
            item.disabled && "pointer-events-none opacity-50",
          )}
          onClick={(e) => {
            e.stopPropagation()
            if (hasChildren) return
            item.onClick?.()
            ctx.onClose()
          }}
        >
          {item.icon && (
            <span className={cn(menuIconClass, item.description && menuIconTopClass)}>
              {item.icon}
            </span>
          )}
          {item.description ? (
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex items-center gap-2">
                <span className="flex-1 truncate">{item.label}</span>
                {shortcut && <span className={menuShortcutClass}>{shortcut}</span>}
              </span>
              <span className={menuDescriptionClass}>{item.description}</span>
            </span>
          ) : (
            <>
              <span className="flex-1">{item.label}</span>
              {shortcut && <span className={menuShortcutClass}>{shortcut}</span>}
            </>
          )}
          {hasChildren && <HugeiconsIcon icon={ChevronRightIcon} className={menuChevronClass} />}
        </button>
      </div>
      {hasChildren && submenuOpen && (
        <div data-slot="context-menu-content" className="absolute left-full top-0 z-50 min-w-72 rounded-lg bg-popover p-1 shadow-md ring-1 ring-foreground/10">
          {item.children!.map((child, i) => (
            <ContextMenuEntryRow key={i} entry={child} ctx={ctx} />
          ))}
        </div>
      )}
    </div>
  )
}

function ContextMenuEntryRow({ entry, ctx }: { entry: ContextMenuEntry; ctx: MenuContext }) {
  if (entry.type === 'separator') {
    return <div className={menuSeparatorClass} />
  }
  return <ContextMenuRow item={entry} ctx={ctx} />
}

export function ContextMenu() {
  const { open, x, y, items, close } = useContextMenuStore()
  const ref = useRef<HTMLDivElement>(null)
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null)
  const shortcuts = useBindingShortcuts()

  useEffect(() => {
    if (!open) return
    setHoveredLabel(null)

    // Dismiss on pointerdown rather than mousedown: panes such as the terminal
    // cancel pointerdown (they use it to start a selection), which suppresses
    // the compatibility mousedown event and would leave the menu open when the
    // user clicks the pane area.
    const handlePointerDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        close()
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }

    document.addEventListener('pointerdown', handlePointerDown, true)
    document.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      document.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [open, close])

  useEffect(() => {
    if (!open || !ref.current) return

    const el = ref.current
    const rect = el.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight

    let adjustedX = x
    let adjustedY = y

    if (x + rect.width > vw) adjustedX = vw - rect.width - 8
    if (y + rect.height > vh) adjustedY = vh - rect.height - 8
    if (adjustedX < 0) adjustedX = 8
    if (adjustedY < 0) adjustedY = 8

    el.style.left = `${adjustedX}px`
    el.style.top = `${adjustedY}px`
  }, [open, x, y])

  if (!open) return null

  return (
    <div
      ref={ref}
      data-slot="context-menu-content"
      className="fixed z-9999 min-w-72 bg-popover rounded-lg p-1 shadow-md ring-1 ring-foreground/10 animate-in fade-in-0 zoom-in-95 duration-100"
      style={{ left: x, top: y }}
      onContextMenu={(e) => { e.preventDefault(); close() }}
    >
      {items.map((entry, i) => (
        <ContextMenuEntryRow
          key={i}
          entry={entry}
          ctx={{ onClose: close, hoveredLabel, onHover: setHoveredLabel, shortcuts }}
        />
      ))}
    </div>
  )
}
