import { useEffect, useRef } from 'react'
import { Restty } from 'terminal'
import { invoke } from '@tauri-apps/api/core'
import { useTilingStore } from '@/store/tiling-store'

interface TerminalPaneProps {
  id: number
  isFocused: boolean
}

export function TerminalPane({ id, isFocused }: TerminalPaneProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const resttyRef = useRef<Restty | null>(null)
  const focusPaneById = useTilingStore(s => s.focusPaneById)

  useEffect(() => {
    const el = rootRef.current
    if (!el) return

    const onPointerDown = () => focusPaneById(id)
    el.addEventListener('pointerdown', onPointerDown, { capture: true })
    return () => el.removeEventListener('pointerdown', onPointerDown, { capture: true })
  }, [id, focusPaneById])

  useEffect(() => {
    const el = rootRef.current
    if (!el) return

    let mounted = true
    const raf = requestAnimationFrame(() => {
      const restty = new Restty({
        root: el,
        createInitialPane: { focus: true },
        paneStyles: {
          splitBackground: 'transparent',
          paneBackground: 'transparent',
          inactivePaneOpacity: 1,
          activePaneOpacity: 1,
          dividerThicknessPx: 0,
          opacityTransitionMs: 0,
        },
        shortcuts: false,
        defaultContextMenu: false,
      })

      if (!mounted) { restty.destroy(); return }

      resttyRef.current = restty

      // restty.applyTheme({ raw: {}, colors: { background: { r: 0, g: 0, b: 0, a: 255 }, palette: Array.from({ length: 256 }) } })

      invoke<number>('get_pty_port').then(port => {
        if (!mounted) return
        if (port > 0) {
          restty.connectPty(`ws://127.0.0.1:${port}/pty`)
        }
      }).catch(() => {
        // PTY server not available
      })
    })

    return () => {
      mounted = false
      cancelAnimationFrame(raf)
      resttyRef.current?.destroy()
      resttyRef.current = null
    }
  }, [id])

  useEffect(() => {
    if (isFocused) {
      resttyRef.current?.focus()
    }
  }, [isFocused])

  return <div ref={rootRef} className="w-full h-full mix-blend-screen" />

}
