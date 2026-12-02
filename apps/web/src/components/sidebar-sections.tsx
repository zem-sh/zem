import { type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { HugeiconsIcon } from '@hugeicons/react'
import { ChevronRightIcon } from '@hugeicons/core-free-icons'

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
}

/**
 * Vertical list of collapsible sidebar sections. Collapsed sections collapse to
 * their header row; open sections take a default height and shrink (with an
 * internal scroll) only when the stack would overflow the sidebar.
 */
const OPEN_MAX_HEIGHT = 'max-h-56' // h-56
const OPEN_MIN_HEIGHT = 'min-h-48' // h-48

export function SidebarSections({ sections, className }: { sections: SidebarSection[]; className?: string }) {
  return (
    <div className={cn('flex min-h-0 flex-1 flex-col justify-end', className)}>
      {sections.map((section) => (
        <div
          key={section.id}
          className={cn('flex min-h-0 flex-col overflow-hidden', section.open ? 'shrink' : 'shrink-0')}
        >
          <SectionHeader section={section} />
          <div
            aria-hidden={!section.open}
            className="grid transition-[grid-template-rows] duration-200 ease-out"
            style={{ gridTemplateRows: section.open ? '1fr' : '0fr' }}
          >
            <div className="min-h-0 overflow-hidden">
              <div
                className={cn(
                  'overflow-y-auto scrollbar-none transition-opacity duration-150',
                  OPEN_MAX_HEIGHT,
                  OPEN_MIN_HEIGHT,
                  section.open ? 'opacity-100' : 'opacity-0'
                )}
              >
                {section.body}
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

function SectionHeader({ section }: { section: SidebarSection }) {
  const collapsible = section.collapsible !== false
  const rowClass = 'flex w-full shrink-0 items-center pl-1 pr-2.5 py-2 text-sm text-muted-foreground'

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
      aria-expanded={section.open}
      className={cn(rowClass, 'max-h-8 cursor-pointer gap-1 hover:text-sidebar-foreground')}
    >
      <span className="flex min-w-0 flex-1 items-center gap-1 text-left">
        <span className="truncate">{section.label}</span>
        <HugeiconsIcon icon={ChevronRightIcon}
          className={cn('size-4 shrink-0 transition-transform duration-200', section.open && 'rotate-90')}
        />
      </span>
      {section.trailing}
    </button>
  )
}
