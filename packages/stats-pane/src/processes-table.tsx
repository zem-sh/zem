import { useState, useRef, useEffect } from 'react'
import { formatBytes } from './utils'
import type { ProcessInfo } from './types'

interface ProcessesTableProps {
  processes: ProcessInfo[]
}

export function ProcessesTable({ processes }: ProcessesTableProps) {
  const [sort, setSort] = useState<'cpu' | 'memory' | 'name'>('cpu')
  const ref = useRef<HTMLDivElement>(null)
  const [atTop, setAtTop] = useState(true)
  const [atBottom, setAtBottom] = useState(true)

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

  if (!Array.isArray(processes) || processes.length === 0) return null

  const sorted = [...processes]
    .sort((a, b) => {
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

  return (
    <div
      ref={ref}
      className="rounded-md overflow-y-auto scrollbar-thin min-h-0 flex-1"
      style={{ backgroundColor: "var(--card)", maskImage: mask, WebkitMaskImage: mask }}
    >
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-muted rounded-t-md">
          <tr>
            <th className="h-10 p-4 text-left font-medium">PID</th>
            <th
              className="h-10 p-4 text-left font-medium cursor-pointer select-none"
              onClick={() => setSort('name')}
            >
              Name {sort === 'name' && '↑'}
            </th>
            <th
              className="h-10 p-4 text-right font-medium cursor-pointer select-none"
              onClick={() => setSort('cpu')}
            >
              CPU {sort === 'cpu' && '↑'}
            </th>
            <th
              className="h-10 p-4 text-right font-medium cursor-pointer select-none"
              onClick={() => setSort('memory')}
            >
              Memory {sort === 'memory' && '↑'}
            </th>
            <th className="h-10 p-4 text-right font-medium"></th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((proc) => (
            <tr key={proc.pid} className="border-none hover:bg-muted/50">
              <td className="p-4 text-muted-foreground">
                {proc.pid}
              </td>
              <td className="p-4 font-medium truncate max-w-[120px]" title={proc.name}>
                {proc.name}
              </td>
              <td className="p-4 text-right tabular-nums">
                {(proc.cpu_usage ?? 0).toFixed(1)}%
              </td>
              <td className="p-4 text-right tabular-nums">
                {formatBytes(proc.memory_kb * 1024)}
              </td>
              <td className="p-4 text-right text-muted-foreground">
                ...
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
