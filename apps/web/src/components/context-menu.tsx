import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useContextMenuStore, type ContextMenuItem, type ContextMenuColors, type ContextMenuEntry } from '@/store/context-menu-store'
import { ChevronRightIcon } from '@hugeicons/core-free-icons'
import { cn } from '@/lib/utils'
import { useBindingShortcuts } from '@/lib/keybinding-format'
import { Icon, DropdownMenuShortcut, menuChevronClass, menuDescriptionClass, menuIconClass, menuIconTopClass, menuRowClass, menuRowHoverClass, menuSeparatorClass, menuSurfaceClass } from '@zem-sh/ui'

/** Binding id → formatted shortcut, resolved once per registry snapshot. */
type ShortcutMap = Map<string, string>

interface MenuContext {
  onClose: () => void
  shortcuts: ShortcutMap
}

/**
 * The single row used by every context menu entry, whether it runs an action or
 * opens a submenu. Submenus are just rows with `children`: hovering opens the
 * nested panel, clicking does nothing.
 */
function ContextMenuRow({ item, ctx }: { item: ContextMenuItem; ctx: MenuContext }) {
  const [submenuOpen, setSubmenuOpen] = useState(false)
  const [hovered, setHovered] = useState(false)
  const hasChildren = !!item.children?.length
  const hasChevronMenu = !!item.chevronChildren?.length
  const shortcut = item.binding ? ctx.shortcuts.get(item.binding) : item.shortcut
  const highlighted = hovered || submenuOpen

  return (
    <div
      className="group/pane-menu-row relative"
      onMouseEnter={() => {
        setHovered(true)
        if (hasChildren) setSubmenuOpen(true)
      }}
      onMouseLeave={() => {
        setHovered(false)
        if (hasChildren || hasChevronMenu) setSubmenuOpen(false)
      }}
    >
      <button
        type="button"
        role="menuitem"
        data-slot={hasChildren ? 'menu-sub-trigger' : 'menu-item'}
        data-highlighted={highlighted ? '' : undefined}
        data-popup-open={submenuOpen ? '' : undefined}
        className={cn(
          menuRowClass,
          menuRowHoverClass,
          // Menu rows are clickable: show the pointer, not the arrow cursor
          // (menuRowClass inherits `cursor-default` from the dropdown spec).
          "cursor-pointer",
          hasChevronMenu && "pr-9 group-hover/pane-menu-row:bg-muted-foreground/15 group-hover/pane-menu-row:text-foreground",
          item.danger && "text-destructive hover:text-destructive",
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
              {shortcut && <DropdownMenuShortcut>{shortcut}</DropdownMenuShortcut>}
            </span>
            <span className={menuDescriptionClass}>{item.description}</span>
          </span>
        ) : (
          <>
            <span className="flex-1">{item.label}</span>
            {shortcut && <DropdownMenuShortcut>{shortcut}</DropdownMenuShortcut>}
          </>
        )}
        {hasChildren && <Icon icon={ChevronRightIcon} className={menuChevronClass} />}
      </button>
      {hasChevronMenu && (
        <button
          type="button"
          data-pane-menu-chevron=""
          aria-label={`${item.label} variants`}
          className="absolute right-1 top-1/2 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md bg-transparent text-muted-foreground shadow-none hover:bg-transparent hover:text-foreground"
          onMouseEnter={() => {
            setHovered(true)
            setSubmenuOpen(true)
          }}
          onClick={(e) => {
            e.stopPropagation()
            setSubmenuOpen(open => !open)
          }}
        >
          <Icon icon={ChevronRightIcon} className={menuChevronClass} />
        </button>
      )}
      {(hasChildren || hasChevronMenu) && submenuOpen && (
        <div
          role="menu"
          data-slot="context-menu-content"
          className={cn("t-dropdown-enter", menuSurfaceClass, "absolute left-full top-0 z-50 min-w-72 shadow-lg")}
        >
          {(hasChildren ? item.children! : item.chevronChildren!).map((child, i) => (
            <ContextMenuEntryRow key={i} entry={child} ctx={ctx} />
          ))}
        </div>
      )}
    </div>
  )
}

function ContextMenuColorsRow({ entry, ctx }: { entry: ContextMenuColors; ctx: MenuContext }) {
  return (
    <div
      role="group"
      aria-label="Session color"
      className="px-2 py-1.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        {entry.presets.map((preset) => {
          // The default (null) swatch never shows a selected ring.
          const selected = preset.value !== null && (entry.current ?? null) === preset.value
          const label = selected ? `${preset.label} (current)` : preset.label
          return (
            <button
              key={preset.label}
              type="button"
              role="menuitemradio"
              aria-checked={selected}
              aria-label={label}
              title={label}
              className={cn(
                'relative size-5 cursor-pointer overflow-hidden rounded-full border border-black/15 shadow-sm transition-transform outline-none hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring',
                selected && 'ring-2 ring-foreground/60 ring-offset-1 ring-offset-popover',
              )}
              style={{ backgroundColor: preset.swatch ?? preset.value ?? 'var(--color-foreground)' }}
              onClick={(e) => {
                e.stopPropagation()
                entry.onSelect(preset.value)
                ctx.onClose()
              }}
            >
              {preset.value === null && (
                <span className="absolute left-1/2 top-1/2 h-px w-4 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-background" />
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function ContextMenuEntryRow({ entry, ctx }: { entry: ContextMenuEntry; ctx: MenuContext }) {
  if (entry.type === 'separator') {
    return <div role="separator" className={menuSeparatorClass} />
  }
  if (entry.type === 'colors') {
    return <ContextMenuColorsRow entry={entry} ctx={ctx} />
  }
  return <ContextMenuRow item={entry} ctx={ctx} />
}

interface ContextMenuView {
  x: number
  y: number
  items: ContextMenuEntry[]
  starting: boolean
  closing: boolean
}

type ContextMenuOrigin = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

export function ContextMenu() {
  const { open, x, y, items, close } = useContextMenuStore()
  const ref = useRef<HTMLDivElement>(null)
  const shortcuts = useBindingShortcuts()
  // Keeps a snapshot of the menu while the transitions.dev close scale plays
  // (the store clears `items` as soon as it closes).
  const [view, setView] = useState<ContextMenuView | null>(null)
  const [origin, setOrigin] = useState<ContextMenuOrigin>('top-left')

  useEffect(() => {
    if (open) {
      setView({ x, y, items, starting: true, closing: false })
    } else {
      setView(v => (v && !v.closing ? { ...v, starting: false, closing: true } : v))
    }
  }, [open])

  // While open, follow coordinate/item patches without restarting the entry.
  useEffect(() => {
    if (!open) return
    setView(v => {
      if (!v || v.closing) return v
      if (v.x === x && v.y === y && v.items === items) return v
      return { ...v, x, y, items }
    })
  }, [open, x, y, items])

  // Drop data-starting-style on the next frame so the transition to scale(1)
  // runs; unmount after the close duration.
  useEffect(() => {
    if (!view?.starting) return
    const id = requestAnimationFrame(() => {
      setView(v => (v && v.starting ? { ...v, starting: false } : v))
    })
    return () => cancelAnimationFrame(id)
  }, [view?.starting])

  useEffect(() => {
    if (!view?.closing) return
    const timer = setTimeout(() => setView(null), 150)
    return () => clearTimeout(timer)
  }, [view?.closing])

  useEffect(() => {
    if (!open) return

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

  useLayoutEffect(() => {
    if (!view || !ref.current) return

    const el = ref.current
    const rect = el.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight

    let adjustedX = view.x
    let adjustedY = view.y
    let horizontal: 'left' | 'right' = 'left'
    let vertical: 'top' | 'bottom' = 'top'

    if (view.x + rect.width > vw) {
      adjustedX = vw - rect.width - 8
      horizontal = 'right'
    }
    if (view.y + rect.height > vh) {
      adjustedY = vh - rect.height - 8
      vertical = 'bottom'
    }
    if (adjustedX < 0) adjustedX = 8
    if (adjustedY < 0) adjustedY = 8

    el.style.left = `${adjustedX}px`
    el.style.top = `${adjustedY}px`
    const nextOrigin = `${vertical}-${horizontal}` as ContextMenuOrigin
    setOrigin(o => (o === nextOrigin ? o : nextOrigin))
  }, [view])

  if (!view) return null

  return (
    <div
      ref={ref}
      role="menu"
      data-slot="context-menu-content"
      data-origin={origin}
      data-starting-style={view.starting ? '' : undefined}
      data-ending-style={view.closing ? '' : undefined}
      className={cn("t-dropdown", menuSurfaceClass, "fixed z-9999 min-w-72")}
      style={{ left: view.x, top: view.y }}
      onContextMenu={(e) => { e.preventDefault(); close() }}
    >
      {view.items.map((entry, i) => (
        <ContextMenuEntryRow
          key={i}
          entry={entry}
          ctx={{ onClose: close, shortcuts }}
        />
      ))}
    </div>
  )
}
