import { DotmSquare17 } from '@/components/ui/dotm-square-17'
import { cn } from '@/lib/utils'

interface LoadingIndicatorProps {
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

const sizeMap = {
  xs: { size: 10, dotSize: 2 },
  sm: { size: 16, dotSize: 3 },
  md: { size: 24, dotSize: 4 },
  lg: { size: 32, dotSize: 6 },
}

export function LoadingIndicator({ size = 'md', className }: LoadingIndicatorProps) {
  const { size: dotSize, dotSize: ds } = sizeMap[size]
  return (
    <div className={cn('flex items-center justify-center', className)}>
      <DotmSquare17 size={dotSize} dotSize={ds} />
    </div>
  )
}
