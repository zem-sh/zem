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

  const buttons = [
    {
      color: 'bg-[#FF5F57]',
      hoverColor: 'hover:bg-[#FF5F57]',
      mutedColor: 'bg-muted-foreground/80',
      icon: (
        <svg viewBox="0 0 12 12" className="size-2.5">
          <path d="M3.5 3.5l5 5M8.5 3.5l-5 5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" fill="none" />
        </svg>
      ),
      action: () => appWindow.close(),
    },
    {
      color: 'bg-[#FFBD2E]',
      hoverColor: 'hover:bg-[#FFBD2E]',
      mutedColor: 'bg-muted-foreground/80',
      icon: (
        <svg viewBox="0 0 12 12" className="size-2.5">
          <path d="M2.5 6h7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" fill="none" />
        </svg>
      ),
      action: () => appWindow.minimize(),
    },
    {
      color: 'bg-[#28C840]',
      hoverColor: 'hover:bg-[#28C840]',
      mutedColor: 'bg-muted-foreground/80',
      icon: (
        <svg viewBox="0 0 12 12" className="size-2.5">
          <path d="M2.5 8.5L6 3l3.5 5.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
      ),
      action: () => appWindow.toggleMaximize(),
    },
  ]

  return (
    <div
      className={cn('flex items-center gap-2.5', className)}
      onMouseLeave={() => setHovered(null)}
    >
      {buttons.map((btn, i) => (
        <button
          key={i}
          className={cn(
            'size-4 rounded-full flex items-center justify-center transition-colors',
            isFocused ? btn.color : btn.mutedColor,
            hovered === i ? 'text-black/60' : 'text-transparent'
          )}
          onMouseEnter={() => setHovered(i)}
          onClick={btn.action}
        >
          {btn.icon}
        </button>
      ))}
    </div>
  )
}
