import { useState, useEffect } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { cn } from '@/lib/utils'

export function TrafficLights({ className }: { className?: string }) {
  const [hovered, setHovered] = useState<number | null>(null)
  const [isFocused, setIsFocused] = useState(true)
  const appWindow = getCurrentWindow()

  useEffect(() => {
    const unlisten = appWindow.onFocusChanged(({ payload }) => {
      setIsFocused(payload)
    })
    return () => {
      unlisten.then((unlistenFn) => unlistenFn())
    }
  }, [appWindow])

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
      className={cn('flex items-center gap-2', className)}
      onMouseLeave={() => setHovered(null)}
    >
      {buttons.map((btn, i) => (
        <button
          key={i}
          className={cn(
            'size-3.5 rounded-full flex items-center justify-center transition-colors',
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
