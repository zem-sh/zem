import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { useContextMenuStore, type ContextMenuItem, type ContextMenuEntry } from '@/store/context-menu-store'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

function ContextMenuSubmenu({ item, hoveredLabel, onHover }: { item: ContextMenuItem; hoveredLabel: string | null; onHover: (label: string | null) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const close = useContextMenuStore(s => s.close)

  return (
    <div
      ref={ref}
      className="relative"
      onMouseEnter={() => { setOpen(true); onHover(item.label) }}
      onMouseLeave={() => { setOpen(false); onHover(null) }}
    >
      <div className="relative flex items-center">
        {hoveredLabel === item.label && (
          <motion.div
            layoutId="context-menu-indicator"
            className="absolute inset-0 rounded-md bg-secondary/15"
            transition={{ type: "spring", stiffness: 500, damping: 35 }}
          />
        )}
        <button
          className="relative z-10 flex items-center gap-2 w-full p-2  text-xs outline-none text-left cursor-default"
          onClick={(e) => { e.stopPropagation() }}
        >
          {item.icon && <span className="size-3.5 shrink-0">{item.icon}</span>}
          <span className="flex-1">{item.label}</span>
          <ChevronRight className="size-3 shrink-0 ml-auto" />
        </button>
      </div>
      {open && item.children && item.children.length > 0 && (
        <div className="absolute left-full top-0 min-w-56 bg-popover rounded-lg p-1 shadow-md ring-1 ring-foreground/10 z-50">
          {item.children.map((child, i) => (
            <ContextMenuItemComponent key={i} item={child} onClose={close} hoveredLabel={hoveredLabel} onHover={onHover} />
          ))}
        </div>
      )}
    </div>
  )
}

function ContextMenuItemComponent({ item, onClose, hoveredLabel, onHover }: { item: ContextMenuItem; onClose: () => void; hoveredLabel: string | null; onHover: (label: string | null) => void }) {
  if (item.children && item.children.length > 0) {
    return <ContextMenuSubmenu item={item} hoveredLabel={hoveredLabel} onHover={onHover} />
  }

  return (
    <div
      className="relative"
      onMouseEnter={() => onHover(item.label)}
      onMouseLeave={() => onHover(null)}
    >
      {hoveredLabel === item.label && (
        <motion.div
          layoutId="context-menu-indicator"
          className="absolute inset-0 rounded-md bg-secondary/15"
          transition={{ type: "spring", stiffness: 500, damping: 35 }}
        />
      )}
      <button
        className={cn(
          "relative z-10 flex items-center gap-2 w-full p-2 text-xs outline-none text-left cursor-default",
          item.danger && "text-destructive",
          item.disabled && "opacity-50 pointer-events-none"
        )}
        onClick={() => { item.onClick?.(); onClose() }}
      >
        {item.icon && <span className="size-3.5 shrink-0 self-start mt-0.5">{item.icon}</span>}
        {item.description ? (
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex items-center gap-2">
              <span className="flex-1 truncate">{item.label}</span>
              {item.shortcut && <span className="ml-auto text-muted-foreground text-[10px]">{item.shortcut}</span>}
            </span>
            <span className="truncate text-muted-foreground/80 text-[10px]">{item.description}</span>
          </span>
        ) : (
          <>
            <span className="flex-1">{item.label}</span>
            {item.shortcut && <span className="ml-auto text-muted-foreground text-[10px]">{item.shortcut}</span>}
          </>
        )}
      </button>
    </div>
  )
}

function ContextMenuEntryComponent({ entry, onClose, hoveredLabel, onHover }: { entry: ContextMenuEntry; onClose: () => void; hoveredLabel: string | null; onHover: (label: string | null) => void }) {
  if (entry.type === 'separator') {
    return <div className="my-1 h-px bg-border" />
  }
  return <ContextMenuItemComponent item={entry} onClose={onClose} hoveredLabel={hoveredLabel} onHover={onHover} />
}

export function ContextMenu() {
  const { open, x, y, items, close } = useContextMenuStore()
  const ref = useRef<HTMLDivElement>(null)
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null)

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
      className="fixed z-9999 min-w-56 bg-popover rounded-lg p-1 shadow-md ring-1 ring-foreground/10 animate-in fade-in-0 zoom-in-95 duration-100"
      style={{ left: x, top: y }}
      onContextMenu={(e) => { e.preventDefault(); close() }}
    >
      {items.map((entry, i) => (
        <ContextMenuEntryComponent key={i} entry={entry} onClose={close} hoveredLabel={hoveredLabel} onHover={setHoveredLabel} />
      ))}
    </div>
  )
}
