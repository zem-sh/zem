import { useCallback, useRef } from 'react'
import { useToast } from '@/components/toast-provider'
import { usePaletteRecencyStore } from '@/store/palette-recency-store'
import type { PaletteItem } from './types'

/**
 * The single entry point for activating a palette item.
 *
 * Records the use (frecency), closes first so a dialog the item opens never
 * stacks on top of the palette, guards against a double activation (Enter plus
 * a click), and surfaces a rejection instead of swallowing it.
 */
export function usePaletteExecute(setOpen: (open: boolean) => void) {
  const { showToast } = useToast()
  const record = usePaletteRecencyStore((s) => s.record)
  const running = useRef(false)

  return useCallback(
    (item: PaletteItem) => {
      if (running.current) return
      running.current = true
      record(item.id)
      if (item.keepOpen !== true) setOpen(false)
      void (async () => {
        try {
          await item.run()
        } catch (error) {
          showToast({ title: `${item.title} failed`, description: String(error), status: 'error' })
        } finally {
          running.current = false
        }
      })()
    },
    [setOpen, showToast, record],
  )
}
