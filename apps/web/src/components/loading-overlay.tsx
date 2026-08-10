import { useEffect, useState } from 'react'
import { useSettingsStore } from '@/store/settings-store'
import { useConnectionStore } from '@/store/connection-store'
import { DotmSquare17 } from '@/components/ui/dotm-square-17'

const MAX_RETRIES = 3

export function LoadingOverlay() {
  const visible = useSettingsStore((s) => s.loaderVisible)
  const reconnecting = useConnectionStore(s => s.reconnecting)
  const retryCount = useConnectionStore(s => s.retryCount)
  const [fading, setFading] = useState(false)
  const [mounted, setMounted] = useState(true)

  useEffect(() => {
    const el = document.getElementById('app-loader')
    if (el) el.remove()
  }, [])

  // Track whether we should be mounted
  useEffect(() => {
    const shouldShow = visible || reconnecting
    if (shouldShow) {
      setMounted(true)
      setFading(false)
      return
    }
    setFading(true)
    const timer = setTimeout(() => setMounted(false), 400)
    return () => clearTimeout(timer)
  }, [visible, reconnecting])

  if (!mounted) return null

  const isReconnecting = reconnecting

  return (
    <div
      className='fixed inset-0 bg-background flex flex-col justify-center items-center z-50 gap-5'
      style={{
        opacity: fading ? 0 : 1,
        transition: 'opacity 0.4s ease-out',
        pointerEvents: fading ? 'none' : 'auto',
      }}
    >
      {isReconnecting ? (
        <>
          <DotmSquare17 size={28} dotSize={4} color="#fbbf24" />
          <div className="flex flex-col items-center gap-1.5 mt-4 text-center">
            <span className="text-sm font-medium text-foreground">
              Connection Lost
            </span>
            <span className="text-xs text-muted-foreground">
              Reconnecting... ({retryCount}/{MAX_RETRIES})
            </span>
          </div>
        </>
      ) : (
        <DotmSquare17 size={28} dotSize={4} />
      )}
    </div>
  )
}
