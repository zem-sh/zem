import { useEffect } from 'react'
import { useSettingsStore } from '@/store/settings-store'
import { useConnectionStore } from '@/store/connection-store'
import { DotmSquare17 } from '@/components/dotm-square-17'

const MAX_RETRIES = 3
const FADE_MS = 400

export function LoadingOverlay() {
  const visible = useSettingsStore((s) => s.loaderVisible)
  const reconnecting = useConnectionStore(s => s.reconnecting)
  const retryCount = useConnectionStore(s => s.retryCount)

  // The boot overlay is the one index.html already painted, because React
  // cannot render until the module graph has loaded. React takes that element
  // over rather than replacing it, so the dots keep running the same CSS
  // animation across the handoff instead of restarting on a second overlay.
  useEffect(() => {
    const el = document.getElementById('app-loader')
    if (!el) return
    if (visible && !reconnecting) {
      el.style.display = ''
      el.style.opacity = '1'
      el.style.transition = ''
      el.style.pointerEvents = ''
      return
    }
    // The reconnect overlay is opaque and paints on top, so there is nothing
    // worth fading out behind it.
    if (reconnecting) {
      el.style.display = 'none'
      return
    }
    el.style.transition = `opacity ${FADE_MS}ms ease-out`
    el.style.opacity = '0'
    el.style.pointerEvents = 'none'
    const timer = setTimeout(() => { el.style.display = 'none' }, FADE_MS)
    return () => clearTimeout(timer)
  }, [visible, reconnecting])

  if (!reconnecting) return null

  return (
    <div className='fixed inset-0 bg-background flex flex-col justify-center items-center z-50 gap-5'>
      <DotmSquare17 size={28} dotSize={4} color="#fbbf24" />
      <div className="flex flex-col items-center gap-1.5 mt-4 text-center">
        <span className="text-sm font-medium text-foreground">
          Connection Lost
        </span>
        <span className="text-xs text-muted-foreground">
          Reconnecting... ({retryCount}/{MAX_RETRIES})
        </span>
      </div>
    </div>
  )
}
