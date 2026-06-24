import { type ReactNode } from 'react'
import { SlidingNumber } from '../animate-ui/primitives/texts/sliding-number'

interface Badge {
  text: string
  color?: string
}

interface StatsCardProps {
  title: string
  icon: ReactNode
  badges?: Badge[]
  number?: number
  suffix?: string
  footer?: string[]
  children?: ReactNode
}

export function StatsCard({ title, icon, badges, number, suffix = '%', footer, children }: StatsCardProps) {
  return (
    <div className="border flex flex-col border-border rounded-md overflow-hidden pt-4 pb-2 bg-card">
      <div className="flex px-3  items-center justify-between gap-1.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
        <div className="flex items-center gap-2">
          {icon}
          <span>{title}</span>
        </div>
        {badges && badges.length > 0 && (
          <div className="flex items-center gap-4">
            {badges.map((badge, i) => (
              <span key={i} className="text-[9px]" style={{ color: badge.color }}>
                {badge.text}
              </span>
            ))}
          </div>
        )}
      </div>
      {number != null && (
        <div className="flex p-4 items-end gap-1">
          <SlidingNumber
            number={number}
            className="text-5xl font-bold text-foreground"
          />
          <span className="text-muted-foreground text-lg">{suffix}</span>
        </div>
      )}
      <div className='w-full flex-1 flex items-center'>
        {children}
      </div>
      {footer && footer.length > 0 && (
        <div className="flex items-center px-3 gap-3 text-xs text-muted-foreground">
          {footer.map((text, i) => (
            <span key={i}>{text}</span>
          ))}
        </div>
      )}
    </div>
  )
}
