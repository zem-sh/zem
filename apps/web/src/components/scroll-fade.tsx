import { useState, useRef, useEffect } from "react"
import { cn } from "@/lib/utils"

export function ScrollFade({ children, className, style, ...props }: { children: React.ReactNode; className?: string; style?: React.CSSProperties } & React.ComponentPropsWithoutRef<"div">) {
  const ref = useRef<HTMLDivElement>(null)
  const [atTop, setAtTop] = useState(true)
  const [atBottom, setAtBottom] = useState(true)
  const [overflows, setOverflows] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      setAtTop(el.scrollTop <= 2)
      setAtBottom(el.scrollTop + el.clientHeight >= el.scrollHeight - 2)
      setOverflows(el.scrollHeight > el.clientHeight + 2)
    }
    update()
    el.addEventListener("scroll", update, { passive: true })
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => {
      el.removeEventListener("scroll", update)
      ro.disconnect()
    }
  }, [])

  const topFade = atTop ? "black 0%" : "transparent 0%"
  const topEnd = atTop ? "black 0px" : "black 32px"
  const botStart = atBottom ? "black calc(100% - 0px)" : "black calc(100% - 32px)"
  const botFade = atBottom ? "black 100%" : "transparent 100%"

  const mask = `linear-gradient(to bottom, ${topFade}, ${topEnd}, ${botStart}, ${botFade})`

  return (
    <div ref={ref} data-slot="sidebar-group-content" data-sidebar="group-content" className={cn('overflow-y-auto scrollbar-none', overflows ? 'flex-1 min-h-0' : 'shrink-0', className)} style={{ ...style, maskImage: mask, WebkitMaskImage: mask }} {...props}>
      {children}
    </div>
  )
}
