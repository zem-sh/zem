import { useState, useRef, useEffect } from 'react'
import { formatBytes } from './utils'
import type { ProcessInfo } from './types'

interface ProcessesTableProps {
  processes: ProcessInfo[]
  onKill?: (pid: number) => void
}

export function ProcessesTable({ processes, onKill }: ProcessesTableProps) {
  const [sort, setSort] = useState<'pid' | 'cpu' | 'memory' | 'name'>('cpu')
  const ref = useRef<HTMLDivElement>(null)
  const [atTop, setAtTop] = useState(true)
  const [atBottom, setAtBottom] = useState(true)
  const [openMenu, setOpenMenu] = useState<number | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      setAtTop(el.scrollTop <= 2)
      setAtBottom(el.scrollTop + el.clientHeight >= el.scrollHeight - 2)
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

  useEffect(() => {
    if (openMenu === null) return
    const close = () => setOpenMenu(null)
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [openMenu])

  if (!Array.isArray(processes) || processes.length === 0) return null

  const sorted = [...processes]
    .sort((a, b) => {
      if (sort === 'pid') return a.pid - b.pid
      if (sort === 'cpu') return (b.cpu_usage ?? 0) - (a.cpu_usage ?? 0)
      if (sort === 'memory') return b.memory_kb - a.memory_kb
      return a.name.localeCompare(b.name)
    })
    .slice(0, 50)

  const topFade = atTop ? "black 0%" : "transparent 0%"
  const topEnd = atTop ? "black 0px" : "black 40px"
  const botStart = atBottom ? "black calc(100% - 0px)" : "black calc(100% - 32px)"
  const botFade = atBottom ? "black 100%" : "transparent 100%"
  const mask = `linear-gradient(to bottom, ${topFade}, ${topEnd}, ${botStart}, ${botFade})`

  const thClass = "h-8 sm:h-10 p-2 sm:p-4 text-left font-medium cursor-pointer select-none whitespace-nowrap"

  return (
    <div
      ref={ref}
      className="rounded-md overflow-y-auto scrollbar-thin flex-1 min-h-0"
      style={{ backgroundColor: "var(--card)", maskImage: mask, WebkitMaskImage: mask }}
    >
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-muted rounded-t-md">
          <tr>
            <th
              className={thClass}
              onClick={() => setSort('pid')}
            >
              PID {sort === 'pid' && '↑'}
            </th>
            <th
              className={thClass}
              onClick={() => setSort('name')}
            >
              Name {sort === 'name' && '↑'}
            </th>
            <th
              className={`${thClass} text-right`}
              onClick={() => setSort('cpu')}
            >
              CPU {sort === 'cpu' && '↑'}
            </th>
            <th
              className={`${thClass} text-right`}
              onClick={() => setSort('memory')}
            >
              Mem {sort === 'memory' && '↑'}
            </th>
            <th className="h-8 sm:h-10 p-2 sm:p-4 w-10" />
          </tr>
        </thead>
        <tbody>
          {sorted.map((proc) => (
            <tr key={proc.pid} className="border-none hover:bg-muted/50">
              <td className="p-2 sm:p-4 tabular-nums text-muted-foreground">
                {proc.pid}
              </td>
              <td className="p-2 sm:p-4 font-medium truncate max-w-[100px] sm:max-w-[200px]" title={proc.exe}>
                <span className="flex items-center gap-2">
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    proc.status === 'Run' ? 'bg-green-400' :
                    proc.status === 'Sleep' ? 'bg-yellow-400' :
                    'bg-muted-foreground'
                  }`} />
                  {proc.name}
                </span>
              </td>
              <td className="p-2 sm:p-4 text-right tabular-nums">
                {(proc.cpu_usage ?? 0).toFixed(1)}%
              </td>
              <td className="p-2 sm:p-4 text-right tabular-nums">
                {formatBytes(proc.memory_kb * 1024)}
              </td>
              <td className="p-2 sm:p-4 text-right relative">
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    setOpenMenu(openMenu === proc.pid ? null : proc.pid)
                  }}
                  className="p-1 rounded hover:bg-muted transition-colors text-muted-foreground"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                    <circle cx="12" cy="5" r="2" />
                    <circle cx="12" cy="12" r="2" />
                    <circle cx="12" cy="19" r="2" />
                  </svg>
                </button>
                {openMenu === proc.pid && (
                  <div className="absolute right-0 top-full mt-1 z-10 bg-popover border border-border rounded-md shadow-md py-1 min-w-[80px]">
                    {onKill && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          onKill(proc.pid)
                          setOpenMenu(null)
                        }}
                        className="w-full text-left px-3 py-1.5 text-xs text-destructive hover:bg-muted transition-colors"
                      >
                        Kill
                      </button>
                    )}
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
