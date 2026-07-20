import { useEffect, useState } from 'react'
import { useLoaderStore } from '@/store/loader-store'
import { DotmSquare17 } from '@/components/ui/dotm-square-17'

export function LoadingOverlay() {
  const visible = useLoaderStore((s) => s.visible)
  const [fading, setFading] = useState(false)
  const [mounted, setMounted] = useState(true)

  useEffect(() => {
    const el = document.getElementById('app-loader')
    if (el) el.remove()
  }, [])

  useEffect(() => {
    if (visible) {
      setMounted(true)
      setFading(false)
      return
    }
    setFading(true)
    const timer = setTimeout(() => setMounted(false), 400)
    return () => clearTimeout(timer)
  }, [visible])

  if (!mounted) return null

  return (
    <div
      className='fixed inset-0 bg-background flex justify-center items-center z-50'

      style={{
        opacity: fading ? 0 : 1,
        transition: 'opacity 0.4s ease-out',
        pointerEvents: fading ? 'none' : 'auto',
      }}
    >
      <DotmSquare17 size={32} dotSize={6} />
    </div>
  )
}
