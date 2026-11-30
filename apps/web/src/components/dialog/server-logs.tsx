import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { Icon } from '@zem-sh/pane'
import { HugeiconsIcon } from '@hugeicons/react'
import { PauseIcon, PlayIcon, Search01Icon, TrashIcon } from '@hugeicons/core-free-icons'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { adminApi, WsConnection, decodeJson, requestWsToken } from '@/lib/api'
import { useToast } from '@/components/toast-provider'
import { DialogSection, DialogSeparator } from './shared'
import { LoadingIndicator } from '@/components/loading-indicator'

interface LogEntry {
  level: string
  target: string
  message: string
  timestamp: number
  source: string
  fields: { name: string; value: string }[]
}

const LEVEL_COLORS: Record<string, string> = {
  INFO: 'text-blue-700 dark:text-blue-400',
  WARN: 'text-yellow-800 dark:text-yellow-400',
  ERROR: 'text-red-700 dark:text-red-400',
  DEBUG: 'text-muted-foreground',
  TRACE: 'text-muted-foreground',
}

const SOURCE_COLORS: Record<string, string> = {
  host: 'text-foreground bg-muted',
}

const LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error']

export function ServerLogs() {
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [filter, setFilter] = useState('')
  const [levelFilter, setLevelFilter] = useState<Set<string>>(new Set())
  const [paused, setPaused] = useState(false)
  const [connected, setConnected] = useState(false)
  const [currentLevel, setCurrentLevel] = useState('info')
  const [changingLevel, setChangingLevel] = useState(false)
  const [sourceFilter, setSourceFilter] = useState<Set<string>>(new Set())
  const wsRef = useRef<WsConnection | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const pausedRef = useRef(paused)
  const logsRef = useRef<LogEntry[]>([])
  const { showToast } = useToast()

  pausedRef.current = paused
  logsRef.current = logs

  const scrollToBottom = useCallback(() => {
    if (containerRef.current && !pausedRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight
    }
  }, [])

  useEffect(() => {
    adminApi.getLogLevel().then(level => {
      setCurrentLevel(level)
    }).catch(() => { })
  }, [])

  useEffect(() => {
    let cancelled = false

    async function connectLogs() {
      try {
        const token = await requestWsToken({ kind: 'admin' })
        if (cancelled) return

        const ws = adminApi.streamLogs()
        wsRef.current = ws

        ws.connect(
          token,
          (data) => {
            const text = typeof data === 'string' ? data : new TextDecoder().decode(data)
            const record = decodeJson<LogEntry>(text)
            setLogs(prev => {
              const next = [...prev, record]
              if (next.length > 2000) return next.slice(-1500)
              return next
            })
          },
          () => setConnected(true),
          () => setConnected(false),
          () => setConnected(false),
        )
      } catch {
        setConnected(false)
      }
    }

    connectLogs()

    return () => {
      cancelled = true
      wsRef.current?.close()
      wsRef.current = null
    }
  }, [])

  useEffect(() => {
    scrollToBottom()
  }, [logs, scrollToBottom])

  const toggleLevel = (level: string) => {
    setLevelFilter(prev => {
      const next = new Set(prev)
      if (next.has(level)) next.delete(level)
      else next.add(level)
      return next
    })
  }

  const toggleSource = (source: string) => {
    setSourceFilter(prev => {
      const next = new Set(prev)
      if (next.has(source)) next.delete(source)
      else next.add(source)
      return next
    })
  }

  const handleLevelChange = async (newLevel: string) => {
    setChangingLevel(true)
    try {
      await adminApi.setLogLevel(newLevel)
      setCurrentLevel(newLevel)
      showToast({
        title: 'Log level updated',
        description: `Server log level set to ${newLevel}`,
        status: 'success',
      })
    } catch (e: any) {
      showToast({
        title: 'Failed to update log level',
        description: e?.message || 'Could not change log level',
        status: 'error',
      })
    } finally {
      setChangingLevel(false)
    }
  }

  const distinctSources = useMemo(
    () => Array.from(new Set(logs.map(l => l.source).filter(Boolean))),
    [logs],
  )

  const filteredLogs = logs.filter(log => {
    if (levelFilter.size > 0 && !levelFilter.has(log.level)) return false
    if (sourceFilter.size > 0 && !sourceFilter.has(log.source)) return false
    if (filter) {
      const lower = filter.toLowerCase()
      return (
        log.message.toLowerCase().includes(lower) ||
        log.target.toLowerCase().includes(lower)
      )
    }
    return true
  })

  return (
    <DialogSection
      title="LOGS"
      fullHeight
      actions={
        <>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setPaused(!paused)}
            className="h-7 text-xs"
          >
            {paused ? <HugeiconsIcon icon={PlayIcon} className="size-3 mr-1" /> : <HugeiconsIcon icon={PauseIcon} className="size-3 mr-1" />}
            {paused ? 'Resume' : 'Pause'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setLogs([])}
            className="h-7 text-xs"
          >
            <HugeiconsIcon icon={TrashIcon} className="size-3 mr-1" />
            Clear
          </Button>
        </>
      }
    >
      <div className="flex items-center shrink-0">
        <div className="relative flex-1">
          <Icon
            icon={Search01Icon}
            size="md"
            className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Search logs..."
            className="pl-7 h-8 text-xs py-0"
          />
        </div>
        <div className="flex items-center gap-1">
          {['INFO', 'WARN', 'ERROR', 'DEBUG'].map(level => (
            <button
              key={level}
              onClick={() => toggleLevel(level)}
              className={`h-8 px-2 text-[10px] rounded-md border transition-colors cursor-pointer ${levelFilter.size === 0 || levelFilter.has(level)
                ? 'bg-muted border-border text-foreground'
                : 'bg-transparent border-transparent text-muted-foreground'
                }`}
            >
              {level}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 ml-2">
          {distinctSources.map(source => (
            <button
              key={source}
              onClick={() => toggleSource(source)}
              className={`h-8 px-2 text-[10px] rounded-md border transition-colors cursor-pointer ${sourceFilter.size === 0 || sourceFilter.has(source)
                ? 'bg-muted border-border text-foreground'
                : 'bg-transparent border-transparent text-muted-foreground'
                }`}
            >
              {source}
            </button>
          ))}
        </div>
      </div>

      <div
        ref={containerRef}
        className="flex-1 overflow-auto scrollbar-none font-mono text-[11px] leading-relaxed min-h-0"
      >
        {filteredLogs.length === 0 ? (
          <div className="text-muted-foreground italic p-2">
            {logs.length === 0 ? 'Waiting for logs...' : 'No matching logs'}
          </div>
        ) : (
          filteredLogs.map((log, i) => (
            <div key={i}>
              {i > 0 && <DialogSeparator />}
              <div className="flex gap-2 py-1.5 px-2">
                <span className="text-muted-foreground shrink-0 w-16">
                  {new Date(log.timestamp).toLocaleTimeString()}
                </span>
                <span className={`shrink-0 w-12 font-medium ${LEVEL_COLORS[log.level] || 'text-foreground'}`}>
                  {log.level}
                </span>
                <span
                  className={`shrink-0 rounded px-1 py-0.5 text-[9px] leading-none self-center ${SOURCE_COLORS[log.source] || 'bg-muted text-muted-foreground'}`}
                  title={log.source}
                >
                  {log.source}
                </span>
                <span className="text-muted-foreground shrink-0 truncate max-w-[120px]" title={log.target}>
                  {log.target}
                </span>
                <span className="text-foreground break-all">
                  {log.message}
                  {log.fields && log.fields.length > 0 && (
                    <span className="text-muted-foreground ml-1">
                      {'{ '}
                      {log.fields.map((f, fi) => (
                        <span key={f.name}>
                          {fi > 0 && ', '}
                          <span className="text-blue-400/70">{f.name}</span>=
                          <span className="text-emerald-400/70">{f.value}</span>
                        </span>
                      ))}
                      {' }'}
                    </span>
                  )}
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="flex items-center gap-2 text-[10px] text-muted-foreground  shrink-0">
        <span className={`size-1.5 rounded-full ${connected ? 'bg-green-600 dark:bg-green-400' : 'bg-red-600 dark:bg-red-400'}`} />
        <span>{connected ? 'Connected' : 'Disconnected'}</span>
        <span>·</span>
        <span>{filteredLogs.length} entries</span>
        {paused && <span className="text-yellow-800 dark:text-yellow-400">· Paused</span>}
        <span className="ml-auto">
          <Select value={currentLevel} onValueChange={handleLevelChange} disabled={changingLevel}>
            <SelectTrigger className="w-24 h-6 text-[10px]">
              {changingLevel ? (
                <LoadingIndicator size="sm" />
              ) : (
                <SelectValue placeholder="Level" />
              )}
            </SelectTrigger>
            <SelectContent>
              {LOG_LEVELS.map(level => (
                <SelectItem key={level} value={level} className="text-xs">
                  {level.charAt(0).toUpperCase() + level.slice(1)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </span>
      </div>
    </DialogSection>
  )
}
