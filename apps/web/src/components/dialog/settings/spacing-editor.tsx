import { useId, useState } from 'react'
import { Link01Icon } from '@hugeicons/core-free-icons'
import { Icon } from '@zem-sh/ui'
import { cn } from '@/lib/utils'
import { useSettingsStore } from '@/store/settings-store'

type Zone = 'gap' | 'top' | 'right' | 'bottom' | 'left'

const MAX_GAP = 64
const SCREEN_W = 400
const SCREEN_H = 220
const MARGIN_X = 84
const MARGIN_Y = 44
const FIELD_W = 40
const REACH = 26
const ELBOW = FIELD_W / 2 + 8

function clampGap(value: number) {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(MAX_GAP, Math.round(value)))
}

/** Draw the configured pixels, capped so the mock panes stay readable. */
function previewPx(value: number, cap: number) {
  return Math.max(0, Math.min(cap, value))
}

function GapField({
  zone,
  label,
  value,
  itemId,
  active,
  onHover,
  onFocus,
  onCommit,
}: {
  zone: Zone
  label: string
  value: number
  itemId: string
  active: boolean
  onHover: (zone: Zone | null) => void
  onFocus: (zone: Zone | null) => void
  onCommit: (value: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <label
      data-dialog-item={itemId}
      className={cn(
        'flex h-7 w-10 items-center justify-center rounded-md border bg-background text-xs tabular-nums',
        'focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40',
        active ? 'border-ring text-foreground' : 'border-border text-muted-foreground',
      )}
      onMouseEnter={() => onHover(zone)}
      onMouseLeave={() => onHover(null)}
    >
      <span className="sr-only">{label}</span>
      <input
        aria-label={label}
        inputMode="numeric"
        value={draft ?? String(value)}
        onFocus={() => onFocus(zone)}
        onBlur={() => {
          const next = clampGap(Number(draft ?? value))
          setDraft(null)
          onCommit(next)
          onFocus(null)
        }}
        onChange={(e) => {
          setDraft(e.target.value)
          const parsed = Number(e.target.value)
          if (e.target.value !== '' && Number.isFinite(parsed)) onCommit(clampGap(parsed))
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            (e.target as HTMLInputElement).blur()
            return
          }
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
          e.preventDefault()
          const current = clampGap(Number(draft ?? value))
          const next = clampGap(current + (e.key === 'ArrowUp' ? 1 : -1))
          setDraft(null)
          onCommit(next)
        }}
        className="w-full bg-transparent text-center outline-none"
      />
    </label>
  )
}

function LinkButton({
  linked,
  label,
  onToggle,
}: {
  linked: boolean
  label: string
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={linked}
      title={label}
      onClick={onToggle}
      className={cn(
        'flex size-6 items-center justify-center rounded-md hover:bg-muted',
        linked ? 'text-primary' : 'text-muted-foreground/50',
      )}
    >
      <Icon icon={Link01Icon} size="sm" />
    </button>
  )
}

function hatchPath(x: number, y: number, w: number, h: number) {
  const lines: string[] = []
  for (let offset = x - h; offset <= x + w; offset += 5) {
    lines.push(`M${offset} ${y + h} L${offset + h} ${y}`)
  }
  return lines.join(' ')
}

function Place({
  x,
  y,
  boardW,
  boardH,
  className,
  children,
}: {
  x: number
  y: number
  boardW: number
  boardH: number
  className?: string
  children: React.ReactNode
}) {
  return (
    <div
      className={cn('absolute', className)}
      style={{ left: `${(x / boardW) * 100}%`, top: `${(y / boardH) * 100}%`, transform: 'translate(-50%, -50%)' }}
    >
      {children}
    </div>
  )
}

/** Defi-style spacing diagram: a miniature tab with a value on each edge and the gap between panes. */
export function SpacingEditor() {
  const clipId = useId().replace(/:/g, '')
  const gaps = useSettingsStore(s => s.gaps)
  const outerTop = useSettingsStore(s => s.outerTopGap)
  const outerRight = useSettingsStore(s => s.outerRightGap)
  const outerBottom = useSettingsStore(s => s.outerBottomGap)
  const outerLeft = useSettingsStore(s => s.outerLeftGap)
  const [hovered, setHovered] = useState<Zone | null>(null)
  const [focused, setFocused] = useState<Zone | null>(null)
  const [linkHorizontal, setLinkHorizontal] = useState<boolean | null>(null)
  const [linkVertical, setLinkVertical] = useState<boolean | null>(null)
  const horizontalLinked = linkHorizontal ?? outerLeft === outerRight
  const verticalLinked = linkVertical ?? outerTop === outerBottom
  const active = focused ?? hovered

  const setGap = (value: number) => useSettingsStore.getState().setGaps(value)
  const setTop = (value: number) => {
    const settings = useSettingsStore.getState()
    settings.setOuterTopGap(value)
    if (verticalLinked) settings.setOuterBottomGap(value)
  }
  const setBottom = (value: number) => {
    const settings = useSettingsStore.getState()
    settings.setOuterBottomGap(value)
    if (verticalLinked) settings.setOuterTopGap(value)
  }
  const setLeft = (value: number) => {
    const settings = useSettingsStore.getState()
    settings.setOuterLeftGap(value)
    if (horizontalLinked) settings.setOuterRightGap(value)
  }
  const setRight = (value: number) => {
    const settings = useSettingsStore.getState()
    settings.setOuterRightGap(value)
    if (horizontalLinked) settings.setOuterLeftGap(value)
  }

  const highlight = (zone: Zone) => active === zone || (
    (zone === 'left' || zone === 'right') && horizontalLinked && (active === 'left' || active === 'right')
  ) || (
    (zone === 'top' || zone === 'bottom') && verticalLinked && (active === 'top' || active === 'bottom')
  )

  const top = previewPx(outerTop, 36)
  const right = previewPx(outerRight, 36)
  const bottom = previewPx(outerBottom, 36)
  const left = previewPx(outerLeft, 36)
  const gap = previewPx(gaps, 24)
  const innerW = Math.max(0, SCREEN_W - left - right)
  const innerH = Math.max(0, SCREEN_H - top - bottom)
  const colW = Math.max(0, (innerW - gap) / 2)
  const rowH = Math.max(0, (innerH - gap) / 2)
  const panes = [
    { x: left, y: top, w: colW, h: innerH, focused: true },
    { x: left + colW + gap, y: top, w: colW, h: rowH, focused: false },
    { x: left + colW + gap, y: top + rowH + gap, w: colW, h: rowH, focused: false },
  ]
  const bands: { zone: Zone; x: number; y: number; w: number; h: number }[] = [
    { zone: 'top', x: 0, y: 0, w: SCREEN_W, h: top },
    { zone: 'bottom', x: 0, y: SCREEN_H - bottom, w: SCREEN_W, h: bottom },
    { zone: 'left', x: 0, y: 0, w: left, h: SCREEN_H },
    { zone: 'right', x: SCREEN_W - right, y: 0, w: right, h: SCREEN_H },
    { zone: 'gap', x: left + colW, y: top, w: gap, h: innerH },
    { zone: 'gap', x: left + colW + gap, y: top + rowH, w: colW, h: gap },
  ]
  const anchors: { zone: Zone; x: number; y: number }[] = [
    { zone: 'top', x: left + colW / 2, y: top / 2 },
    { zone: 'bottom', x: left + colW / 2, y: SCREEN_H - bottom / 2 },
    { zone: 'left', x: left / 2, y: SCREEN_H / 2 },
    { zone: 'right', x: SCREEN_W - right / 2, y: SCREEN_H / 2 },
    { zone: 'gap', x: left + colW + gap / 2, y: top + innerH * 0.75 },
  ]
  const leaders = anchors.map(anchor => {
    const { zone, x, y } = anchor
    if (zone === 'top') {
      return {
        zone,
        points: [[x, y], [x, -REACH], [x - 8, -REACH]] as const,
        field: { x: x - ELBOW, y: -REACH },
      }
    }
    if (zone === 'bottom') {
      return {
        zone,
        points: [[x, y], [x, SCREEN_H + REACH], [x - 8, SCREEN_H + REACH]] as const,
        field: { x: x - ELBOW, y: SCREEN_H + REACH },
      }
    }
    if (zone === 'left') {
      const fieldX = -REACH - ELBOW
      return {
        zone,
        points: [[x, y], [fieldX + FIELD_W / 2, y]] as const,
        field: { x: fieldX, y },
      }
    }
    if (zone === 'right') {
      const fieldX = SCREEN_W + REACH + ELBOW
      return {
        zone,
        points: [[x, y], [fieldX - FIELD_W / 2, y]] as const,
        field: { x: fieldX, y },
      }
    }
    return {
      zone,
      points: [[x, y], [x, SCREEN_H + REACH], [x + 36, SCREEN_H + REACH]] as const,
      field: { x: x + 36 + FIELD_W / 2, y: SCREEN_H + REACH },
    }
  })

  const originX = MARGIN_X
  const originY = MARGIN_Y
  const boardW = SCREEN_W + MARGIN_X * 2
  const boardH = SCREEN_H + MARGIN_Y * 2
  const fieldAt = (index: number) => ({
    x: originX + leaders[index]!.field.x,
    y: originY + leaders[index]!.field.y,
  })
  const hover = (zone: Zone | null) => setHovered(zone)
  const focus = (zone: Zone | null) => setFocused(zone)

  return (
    <div className="px-1 py-2">
      <div className="mb-2 px-1">
        <h3 className="text-sm leading-5">Spacing</h3>
        <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
          Gap between tiled panes, and the space on each edge of the tab
        </p>
      </div>
      <div
        className="relative mx-auto w-full max-w-142 rounded-xl bg-muted/25"
        style={{ aspectRatio: `${boardW} / ${boardH}` }}
        onMouseLeave={() => setHovered(null)}
      >
        <svg
          viewBox={`0 0 ${boardW} ${boardH}`}
          className="absolute inset-0 h-full w-full"
          aria-hidden
        >
          <g transform={`translate(${originX} ${originY})`}>
            <rect x="0" y="0" width={SCREEN_W} height={SCREEN_H} rx="8" className="fill-background" />
            {bands.map((band, i) => highlight(band.zone) && band.w >= 0.5 && band.h >= 0.5 ? (
              <g key={`${band.zone}-${i}`}>
                <clipPath id={`${clipId}-${band.zone}-${i}`}>
                  <rect x={band.x} y={band.y} width={band.w} height={band.h} />
                </clipPath>
                <rect x={band.x} y={band.y} width={band.w} height={band.h} className="fill-primary/30" />
                <path
                  d={hatchPath(band.x, band.y, band.w, band.h)}
                  className="stroke-primary"
                  strokeWidth="0.75"
                  fill="none"
                  clipPath={`url(#${clipId}-${band.zone}-${i})`}
                />
              </g>
            ) : null)}
            {panes.map((pane, i) => (
              <rect
                key={i}
                x={pane.x}
                y={pane.y}
                width={Math.max(0, pane.w)}
                height={Math.max(0, pane.h)}
                rx="5"
                className="fill-muted"
                opacity={pane.focused ? 1 : 0.78}
                stroke="var(--border)"
                strokeWidth={1}
              />
            ))}
            <rect x="0.5" y="0.5" width={SCREEN_W - 1} height={SCREEN_H - 1} rx="8" className="fill-none stroke-muted-foreground/40" />
            {leaders.map(leader => {
              const on = highlight(leader.zone)
              const [dotX, dotY] = leader.points[0]
              return (
                <g key={leader.zone} className={on ? 'stroke-primary fill-primary' : 'stroke-muted-foreground/70 fill-muted-foreground/70'}>
                  <polyline points={leader.points.map(([px, py]) => `${px},${py}`).join(' ')} fill="none" strokeWidth="1" />
                  <circle cx={dotX} cy={dotY} r="2" stroke="none" />
                </g>
              )
            })}
          </g>
        </svg>

        <Place {...fieldAt(0)} boardW={boardW} boardH={boardH}>
          <GapField zone="top" label="Top Spacing" value={outerTop} itemId="settings-layout-outer-top-gap" active={highlight('top')} onHover={hover} onFocus={focus} onCommit={setTop} />
        </Place>
        <Place x={fieldAt(0).x + FIELD_W / 2 + 20} y={fieldAt(0).y} boardW={boardW} boardH={boardH}>
          <LinkButton
            linked={verticalLinked}
            label="Link top and bottom edges"
            onToggle={() => {
              const next = !verticalLinked
              setLinkVertical(next)
              if (next && outerTop !== outerBottom) setBottom(outerTop)
            }}
          />
        </Place>
        <Place {...fieldAt(1)} boardW={boardW} boardH={boardH}>
          <GapField zone="bottom" label="Bottom Spacing" value={outerBottom} itemId="settings-layout-outer-bottom-gap" active={highlight('bottom')} onHover={hover} onFocus={focus} onCommit={setBottom} />
        </Place>
        <Place {...fieldAt(2)} boardW={boardW} boardH={boardH}>
          <GapField zone="left" label="Left Spacing" value={outerLeft} itemId="settings-layout-outer-left-gap" active={highlight('left')} onHover={hover} onFocus={focus} onCommit={setLeft} />
        </Place>
        <Place x={fieldAt(2).x} y={fieldAt(2).y + 32} boardW={boardW} boardH={boardH}>
          <LinkButton
            linked={horizontalLinked}
            label="Link left and right edges"
            onToggle={() => {
              const next = !horizontalLinked
              setLinkHorizontal(next)
              if (next && outerLeft !== outerRight) setRight(outerLeft)
            }}
          />
        </Place>
        <Place {...fieldAt(3)} boardW={boardW} boardH={boardH}>
          <GapField zone="right" label="Right Spacing" value={outerRight} itemId="settings-layout-outer-right-gap" active={highlight('right')} onHover={hover} onFocus={focus} onCommit={setRight} />
        </Place>
        <Place {...fieldAt(4)} boardW={boardW} boardH={boardH}>
          <GapField zone="gap" label="Spacing" value={gaps} itemId="settings-layout-gaps" active={highlight('gap')} onHover={hover} onFocus={focus} onCommit={setGap} />
        </Place>
      </div>
    </div>
  )
}
