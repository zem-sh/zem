import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { cn } from '@/lib/utils'
import { ChevronRight } from '@mynaui/icons-react'

const DEFAULT_WEIGHT = 0.2

export interface SidebarSection {
  id: string
  /** Header content. Omit it (with `collapsible: false`) to render a section
   *  whose body provides its own header. */
  label?: ReactNode
  /** Optional node pinned to the far right of the header (e.g. an item count). */
  trailing?: ReactNode
  /** Body shown (and animated) while the section is open. */
  body: ReactNode
  open: boolean
  onToggle: () => void
  /** When false the header is a static row (no chevron, no click-to-collapse). */
  collapsible?: boolean
  /** Relative starting weight used for sharing vertical space. */
  initialWeight?: number
}

/**
 * Vertical list of collapsible, resizable sidebar sections.
 *
 * Open sections share the available height by weight, with a draggable divider
 * between every neighbour (including before the first section) to resize them.
 * Collapsed sections collapse to their header row.
 */
export function SidebarSections({ sections, className }: { sections: SidebarSection[]; className?: string }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const sectionsRef = useRef(sections)
  sectionsRef.current = sections

  const [weights, setWeights] = useState<number[]>([])
  useEffect(() => {
    setWeights((prev) => {
      const next = prev.slice(0, sections.length)
      while (next.length < sections.length) {
        next.push(sectionsRef.current[next.length]?.initialWeight ?? DEFAULT_WEIGHT)
      }
      return next
    })
  }, [sections.length])

  const openWeights = sections.map((s, i) => (s.open ? (weights[i] ?? DEFAULT_WEIGHT) : 0))
  const sumOpen = openWeights.reduce((a, b) => a + b, 0)

  const draggingRef = useRef(false)
  const shareOf = (i: number) => {
    const w = openWeights[i] ?? 0
    if (w <= 0 || sumOpen <= 0) return 0
    return w / sumOpen
  }

  const startDrag = (topIdx: number) => (e: React.MouseEvent) => {
    e.preventDefault()
    const el = containerRef.current
    if (!el || topIdx < 0 || topIdx + 1 >= sections.length) return
    draggingRef.current = true
    const startY = e.clientY
    const startTop = weights[topIdx] ?? DEFAULT_WEIGHT
    const startBottom = weights[topIdx + 1] ?? DEFAULT_WEIGHT
    const pair = startTop + startBottom
    document.body.style.cursor = 'row-resize'
    document.body.style.userSelect = 'none'

    const onMove = (ev: MouseEvent) => {
      const rect = el.getBoundingClientRect()
      if (rect.height <= 0) return
      const d = (ev.clientY - startY) / rect.height
      const r = Math.max(0.05, Math.min(0.95, startTop / pair + d))
      setWeights((prev) => {
        const next = [...prev]
        next[topIdx] = r * pair
        next[topIdx + 1] = (1 - r) * pair
        return next
      })
    }
    const onUp = () => {
      draggingRef.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const transition = { duration: 0.22, ease: 'easeInOut' } as const

  return (
    <div ref={containerRef} className={cn('flex min-h-0 flex-1 flex-col', className)}>
      {sections.map((section, i) => (
        <motion.div
          key={section.id}
          className="flex min-h-0 flex-col overflow-hidden"
          animate={{ flexGrow: shareOf(i) }}
          transition={draggingRef.current ? { duration: 0 } : transition}
        >
          {i > 0 && (
            <div className="shrink-0 px-1 pt-0.5 pb-0.5">
              <div
                className="h-1 rounded-full cursor-row-resize hover:bg-sidebar-accent active:bg-sidebar-accent/70 transition-colors"
                onMouseDown={startDrag(i - 1)}
              />
            </div>
          )}
          <SectionHeader section={section} />
          <AnimatePresence initial={false}>
            {section.open && (
              <motion.div
                className="min-h-0 flex-1 overflow-hidden"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
              >
                {section.body}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      ))}
    </div>
  )
}

function SectionHeader({ section }: { section: SidebarSection }) {
  const collapsible = section.collapsible !== false
  const rowClass = 'flex w-full shrink-0 items-center px-3 text-sm text-muted-foreground'

  if (!collapsible) {
    if (!section.label) return null
    return (
      <div className={cn(rowClass, 'gap-1')}>
        <span className="w-4 shrink-0" />
        <span className="flex-1 text-left">{section.label}</span>
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={section.onToggle}
      className={cn(rowClass, 'max-h-8 cursor-pointer gap-1 hover:text-sidebar-foreground')}
    >
      <span className="flex min-w-0 flex-1 items-center gap-1 text-left">
        <span className="truncate">{section.label}</span>
        <ChevronRight
          className={cn('size-4 shrink-0 transition-transform duration-200', section.open && 'rotate-90')}
        />
      </span>
      {section.trailing}
    </button>
  )
}
