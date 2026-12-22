import type { MouseEvent } from 'react'
import type { RangeMap } from '@zem-sh/command-search'
import { Icon } from '@zem-sh/ui'
import { Pin02Icon } from '@hugeicons/core-free-icons'
import { CommandItem, CommandShortcut } from '@/components/command'
import { usePaletteRecencyStore } from '@/store/palette-recency-store'
import { HighlightedText } from './highlight'
import { PaletteIconView, PaletteTitleTags } from './icons'
import type { PaletteItem } from './types'

/** One palette row. Shared by the legacy and engine paths. */
export function PaletteRow({
  item,
  ranges,
  index,
  onExecute,
}: {
  item: PaletteItem
  /** Match ranges from the engine; absent on the legacy path. */
  ranges?: RangeMap
  /** Position among items; required when the list is virtualized. */
  index?: number
  onExecute: (item: PaletteItem) => void
}) {
  const isPinned = usePaletteRecencyStore((s) => s.pinned.includes(item.id))
  return (
    <CommandItem
      value={item.id}
      className="cursor-pointer"
      index={index}
      onMouseDown={(e: MouseEvent) => e.preventDefault()}
      onClick={() => onExecute(item)}
    >
      <span className="flex size-4 shrink-0 items-center justify-center">
        <PaletteIconView icon={item.icon} />
      </span>
      {item.description ? (
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-foreground">
            <HighlightedText text={item.title} ranges={ranges?.title} className="truncate" />
            <PaletteTitleTags tags={item.titleTags} />
          </span>
          <HighlightedText
            text={item.description}
            ranges={ranges?.description}
            className="truncate text-muted-foreground text-xs"
            matchClassName="font-medium"
          />
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm font-medium text-foreground">
          <HighlightedText text={item.title} ranges={ranges?.title} className="truncate" />
          <PaletteTitleTags tags={item.titleTags} />
        </span>
      )}
      {isPinned && (
        <span className="flex shrink-0 items-center text-muted-foreground" title="Pinned">
          <Icon icon={Pin02Icon} size="sm" />
        </span>
      )}
      {item.badge && (
        <span className="rounded-md bg-foreground/5 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground ring-1 ring-border/60 ring-inset">
          {item.badge}
        </span>
      )}
      {item.shortcut && <CommandShortcut>{item.shortcut}</CommandShortcut>}
    </CommandItem>
  )
}
