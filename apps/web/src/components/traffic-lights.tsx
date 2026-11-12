import { cn } from '@/lib/utils'
import { isTauri } from '@/lib/platform'
import { useDesktopStore } from '@/store/desktop-store'

/**
 * Reserves the space the native macOS window buttons occupy in the overlay
 * title bar. Nothing is drawn here — the OS owns the buttons — so this is only
 * a spacer, and it must be present from the first paint. It previously waited
 * on an async `@tauri-apps/api/window` import, so the gap was missing until
 * that resolved (and forever if it never did), which let the window buttons
 * overlap whatever sat at the window's top-left.
 */
export function TrafficLights({ className }: { className?: string }) {
  const visible = useDesktopStore(s => s.state?.traffic_lights_visible ?? true)

  if (!isTauri() || !visible) {
    return null
  }

  return <div className={cn('flex w-20 shrink-0 items-center', className)} />
}
