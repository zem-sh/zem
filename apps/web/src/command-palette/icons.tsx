import { Icon } from '@zem-sh/ui'
import { ZapIcon } from '@hugeicons/core-free-icons'
import { renderIconOrEmoji } from '@/lib/pane-icons'
import { cn } from '@/lib/utils'
import type { PaletteIcon, PaletteTitleTag } from './types'

const GLYPH_CLASS = 'text-muted-foreground/80'

/** Resolves an icon descriptor to an element. Only called for rendered rows. */
export function PaletteIconView({ icon }: { icon: PaletteIcon }) {
  if (icon.kind === 'none') return null
  if (icon.kind === 'addon') {
    return (
      <span className="size-4 shrink-0">
        {renderIconOrEmoji(icon.value, <Icon icon={ZapIcon} />)}
      </span>
    )
  }
  return <Icon icon={icon.icon} className={cn(GLYPH_CLASS, icon.className)} />
}

export function PaletteTitleTags({ tags }: { tags?: PaletteTitleTag[] }) {
  if (tags === undefined || tags.length === 0) return null
  return (
    <>
      {tags.map((tag) =>
        tag.kind === 'pane-id' ? (
          <span key="pane-id" className="text-muted-foreground text-[10px] tabular-nums font-mono">
            #{tag.value}
          </span>
        ) : (
          <span key="active" className="text-[10px] bg-accent text-accent-foreground px-1 rounded">
            active
          </span>
        ),
      )}
    </>
  )
}
