import { cn } from '@/lib/utils'
import { ZemLoader } from '@/components/zem-dot-glyph'

interface LoadingIndicatorProps {
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

const sizeMap = {
  sm: 16,
  md: 24,
  lg: 32,
}

export function LoadingIndicator({ size = 'md', className }: LoadingIndicatorProps) {
  return (
    <div className={cn('flex items-center justify-center', className)}>
      <ZemLoader size={sizeMap[size]} />
    </div>
  )
}
