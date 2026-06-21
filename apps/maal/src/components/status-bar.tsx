import { useTilingStore } from '@/store/tiling-store'
import { Button } from './ui/button'
import { ChevronDown, ChevronUp, Globe } from 'lucide-react'
import { GitBranch } from '@mynaui/icons-react'

interface StatusBarProps {
  mode: 'normal' | 'floating'
  hovered: boolean
  onHoverChange: (hovered: boolean) => void
}

function StatusBarContent({ onToggleMode, modeLabel }: {
  onToggleMode: () => void
  modeLabel: string
}) {
  // const focusedWs = useTilingStore(s => s.focusedWs)
  // const workspaces = useTilingStore(s => s.workspaces)
  // const workspaces = useTilingStore(s => s.pane)
  // const ws = workspaces[focusedWs]


  return (
    <div className="flex -mt-1.5 px-2.5 justify-between items-center gap-0.5 text-xs text-muted-foreground">
      <div className="flex items-center gap-3">
        <span className='text-foreground'>NORMAL</span>
        <span className="text-border">-------</span>
        <div className='flex items-center gap-1'>
          <Globe className='size-3 stroke-3' />
          <span className="text-foreground">production</span>
          <span className="">.env</span>
        </div>
        <span className="text-border">|</span>
        <span>[{'—'}]</span>
      </div>
      <div className='flex items-center gap-4'>
        <div className='flex items-center gap-1'>
          <GitBranch className='size-3 stroke-3' />
          <span>main</span>
        </div>
        <span className='text-green-500'>+24</span>
        <span className='text-red-500'>+24</span>
        <Button
          onClick={(e) => { e.stopPropagation(); onToggleMode() }}
          title={modeLabel}
          variant="ghost"
          size={"icon-xs"}
        >
          {modeLabel === 'Float status bar' ? <ChevronDown /> : <ChevronUp />}
        </Button>
      </div>
    </div>
  )
}

export function StatusBar({ mode, hovered, onHoverChange }: StatusBarProps) {
  const toggleStatusBarMode = useTilingStore(s => s.toggleStatusBarMode)

  if (mode === 'normal') {
    return (
      <StatusBarContent
        onToggleMode={toggleStatusBarMode}
        modeLabel="Float status bar"
      />
    )
  }

  return (
    <div
      className="absolute bottom-0 left-0 right-0 z-20"
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
    >
      <div
        className="transition-transform bg-background py-2 duration-200 ease-out"
        style={{ transform: hovered ? 'translateY(0)' : 'translateY(100%)' }}
      >
        <StatusBarContent
          onToggleMode={toggleStatusBarMode}
          modeLabel="Pin status bar"
        />
      </div>
    </div>
  )
}
