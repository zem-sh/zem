import { useEffect } from 'react'
import { useFlashStore } from '@/store/flash-store'
import { activateFlashTarget } from '@/lib/flash/labeler'
import { exitFlash } from '@/lib/flash'
import { cn } from '@/lib/utils'
import { Kbd } from '@/components/ui/kbd'

/**
 * Flash overlay. While active, every `[data-flash]` candidate in the view shows
 * a key-combination label (home-row alphabet, flash.nvim style). Typing the
 * label's letters narrows the candidates and triggers the unique match; Escape
 * cancels. The keybinding engine is suspended for the duration, so plain
 * letters are consumed by flash instead of other shortcuts.
 */
export function FlashMode() {
  const active = useFlashStore((s) => s.active)
  const typed = useFlashStore((s) => s.typed)
  const targets = useFlashStore((s) => s.targets)

  // Keyboard capture while flash is live. State is read fresh via getState so
  // rapid successive keystrokes never see a stale `typed`.
  useEffect(() => {
    if (!active) return

    // Any mouse press exits flash mode: the overlay is pointer-events-none so
    // the click also reaches whatever is underneath, then flash stands down.
    const onMouseDown = () => exitFlash()

    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return

      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        exitFlash()
        return
      }

      if (e.key === 'Backspace') {
        e.preventDefault()
        e.stopPropagation()
        useFlashStore.getState().setTyped(useFlashStore.getState().typed.slice(0, -1))
        return
      }

      if (e.key.length !== 1 || !/[a-z]/i.test(e.key)) return

      const s = useFlashStore.getState()
      const next = s.typed + e.key.toLowerCase()
      const remaining = s.targets.filter((t) => t.label.startsWith(next))

      e.preventDefault()
      e.stopPropagation()

      // No candidate continues the sequence → abort, like flash.nvim.
      if (remaining.length === 0) {
        exitFlash()
        return
      }

      // Unique prefix → activate and leave flash mode.
      if (remaining.length === 1) {
        const target = remaining[0]!
        exitFlash()
        activateFlashTarget(target)
        return
      }

      s.setTyped(next)
    }

    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', onMouseDown, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('mousedown', onMouseDown, true)
    }
  }, [active])

  // Keep labels glued to their elements across scroll/resize.
  useEffect(() => {
    if (!active) return

    const refresh = () => {
      const s = useFlashStore.getState()
      s.refreshTargets(s.targets.map((t) => {
        const r = t.el.getBoundingClientRect()
        return { ...t, x: r.left, y: r.top, w: r.width, h: r.height }
      }))
    }

    window.addEventListener('scroll', refresh, { capture: true, passive: true })
    window.addEventListener('resize', refresh)
    return () => {
      window.removeEventListener('scroll', refresh, true)
      window.removeEventListener('resize', refresh)
    }
  }, [active])

  if (!active) return null

  const filtered = typed.length === 0 ? targets : targets.filter((t) => t.label.startsWith(typed))
  const remaining = new Set(filtered)
  const single = filtered.length === 1 ? filtered[0]! : null

  return (
    <div className="pointer-events-none fixed inset-0 z-[100]">
      {targets.map((t) => {
        const above = t.y > 28
        return (
          <div
            key={t.label}
            className={cn(
              'absolute transition-opacity duration-75',
              above ? '-translate-y-full' : '',
              remaining.has(t) ? 'opacity-100' : 'opacity-25',
            )}
            style={{ left: t.x, top: above ? t.y : t.y + t.h }}
          >
            <FlashLabel label={t.label} typed={typed} />
          </div>
        )
      })}

      <div className="fixed bottom-4 left-1/2 z-[101] flex -translate-x-1/2 items-center gap-2 rounded-full border border-border bg-background/95 px-3 py-1.5 shadow-lg backdrop-blur-sm">
        <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          {typed ? `Flash: ${typed}` : 'Flash'}
        </span>
        {single?.desc && (
          <span className="max-w-56 truncate text-[10px] text-primary">→ {single.desc}</span>
        )}
        <Kbd>Esc</Kbd>
        <span className="text-[10px] text-muted-foreground">cancel</span>
      </div>
    </div>
  )
}

function FlashLabel({ label, typed }: { label: string; typed: string }) {
  const typedPart = label.slice(0, typed.length)
  const next = label[typed.length] ?? ''
  const rest = label.slice(typed.length + 1)

  return (
    <span className="inline-flex items-center rounded px-1 py-0.5 font-mono leading-none shadow-lg ring-1 ring-black/40 bg-primary text-primary-foreground">
      {typedPart && (
        <span className="text-[9px] font-medium line-through opacity-50">{typedPart}</span>
      )}
      <span className="text-[13px] font-bold">{next}</span>
      {rest && <span className="text-[9px] opacity-60">{rest}</span>}
    </span>
  )
}
