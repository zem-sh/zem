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
      className="cursor-pointer gap-2"
      index={index}
      onMouseDown={(e: MouseEvent) => e.preventDefault()}
      onClick={() => onExecute(item)}
    >
      <PaletteIconView icon={item.icon} />
      {item.description ? (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-1.5 text-sm text-foreground">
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
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-foreground">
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
        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
          {item.badge}
        </span>
      )}
      {item.shortcut && <CommandShortcut>{item.shortcut}</CommandShortcut>}
    </CommandItem>
  )
}
