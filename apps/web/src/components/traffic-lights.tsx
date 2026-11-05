import { useState, useEffect } from 'react'
import { cn } from '@/lib/utils'
import { isTauri } from '@/lib/platform'

export function TrafficLights({ className }: { className?: string }) {
  const [hovered, setHovered] = useState<number | null>(null)
  const [isFocused, setIsFocused] = useState(true)
  const [appWindow, setAppWindow] = useState<any>(null)

  useEffect(() => {
    if (!isTauri()) return

    import('@tauri-apps/api/window').then(({ getCurrentWindow }) => {
      const window = getCurrentWindow()
      setAppWindow(window)

      const unlisten = window.onFocusChanged(({ payload }) => {
        setIsFocused(payload)
      })
      return () => {
        unlisten.then((unlistenFn) => unlistenFn())
      }
    })
  }, [])

  if (!isTauri() || !appWindow) {
    return null
  }


  return (
    <div
      className={cn('flex items-center w-20', className)}
      onMouseLeave={() => setHovered(null)}
    >
    </div>
  )
}
