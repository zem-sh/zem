// ─── Highlighting ─────────────────────────────────────────────────────────────
// The engine reports match ranges in original-text offsets; this turns them into
// alternating spans. No `<mark>`: emphasis reuses the palette's own foreground /
// muted tokens so a highlighted row keeps its contrast in every theme.

import { useMemo } from 'react'
import { toSegments, type TextRange } from '@zem-sh/command-search'
import { cn } from '@/lib/utils'

export function HighlightedText({
  text,
  ranges,
  className,
  matchClassName,
}: {
  text: string
  ranges?: readonly TextRange[]
  className?: string
  matchClassName?: string
}) {
  const segments = useMemo(() => toSegments(text, ranges ?? []), [text, ranges])
  return (
    <span className={className}>
      {segments.map((segment, index) =>
        segment.match ? (
          <span key={index} className={cn('font-semibold text-foreground', matchClassName)}>
            {segment.text}
          </span>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </span>
  )
}
