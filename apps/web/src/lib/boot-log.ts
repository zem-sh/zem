/**
 * Boot timeline — one console line per step of start-up, stamped from
 * navigation start, plus the long tasks that overlap it.
 *
 * Everything is kept on `window.__zemBoot`. `__zemBootReport()` prints the whole
 * timeline in order, the gaps between steps, the long tasks and the slowest
 * requests — the fastest way to see what a slow boot is actually waiting on.
 * Marks made before this module loads (index.html) are adopted from the same
 * array.
 *
 * Panes and pane extensions cannot import this module, so the same two calls are
 * installed as `window.__zemBootMark` and `window.__zemBootSpan`.
 */

export interface BootEntry {
  /** Milliseconds since navigation start. */
  t: number
  step: string
  detail?: string
  /** Set on the entry that closes a span. */
  tookMs?: number
}

interface BootGlobals {
  __zemBoot?: BootEntry[]
  __zemBootMark?: (step: string, detail?: unknown) => void
  __zemBootSpan?: (step: string, detail?: unknown) => (endDetail?: unknown) => void
  __zemBootReport?: () => void
}

const globals = window as unknown as BootGlobals
const entries: BootEntry[] = (globals.__zemBoot ??= [])
const longTasks: { t: number; ms: number }[] = []

function format(detail: unknown): string | undefined {
  if (detail === undefined || detail === null) return undefined
  const text =
    typeof detail === 'string'
      ? detail
      : detail instanceof Error
        ? detail.message
        : (() => {
            try {
              return JSON.stringify(detail)
            } catch {
              return String(detail)
            }
          })()
  return text.length > 300 ? `${text.slice(0, 300)}…` : text
}

function line(entry: BootEntry): string {
  const took = entry.tookMs === undefined ? '' : ` (${Math.round(entry.tookMs)}ms)`
  const detail = entry.detail ? ` — ${entry.detail}` : ''
  return `[boot +${Math.round(entry.t)}ms] ${entry.step}${took}${detail}`
}

/** Record one step. */
export function bootMark(step: string, detail?: unknown): void {
  const entry: BootEntry = { t: performance.now(), step, detail: format(detail) }
  entries.push(entry)
  console.info(line(entry))
}

/** Record the start of a step and return the call that closes it, with how long
 *  it took. */
export function bootSpan(step: string, detail?: unknown): (endDetail?: unknown) => void {
  const started = performance.now()
  bootMark(`${step}: start`, detail)
  return (endDetail?: unknown) => {
    const entry: BootEntry = {
      t: performance.now(),
      step: `${step}: done`,
      detail: format(endDetail),
      tookMs: performance.now() - started,
    }
    entries.push(entry)
    console.info(line(entry))
  }
}

/** Print the whole boot: every step, the gaps nothing instrumented explains, the
 *  slowest requests and the long tasks. */
export function bootReport(): void {
  console.info('[boot] timeline — ms since navigation start')
  console.table(
    entries.map((entry) => ({
      at: Math.round(entry.t),
      step: entry.step,
      tookMs: entry.tookMs === undefined ? '' : Math.round(entry.tookMs),
      detail: entry.detail ?? '',
    })),
  )

  const gaps = entries
    .slice(1)
    .map((entry, index) => ({
      gapMs: Math.round(entry.t - entries[index].t),
      before: entries[index].step,
      after: entry.step,
    }))
    .filter((gap) => gap.gapMs >= 100)
    .sort((a, b) => b.gapMs - a.gapMs)
  if (gaps.length > 0) {
    console.info('[boot] gaps of 100ms or more between steps')
    console.table(gaps)
  }

  const slow = performance
    .getEntriesByType('resource')
    .map((resource) => ({
      ms: Math.round(resource.duration),
      kb: Math.round((resource.transferSize || 0) / 1024),
      url: resource.name.replace(location.origin, ''),
    }))
    .filter((resource) => resource.ms >= 200)
    .sort((a, b) => b.ms - a.ms)
    .slice(0, 15)
  if (slow.length > 0) {
    console.info('[boot] slowest requests')
    console.table(slow)
  }

  console.info(
    `[boot] long tasks: ${longTasks.length}, ${longTasks.reduce((sum, task) => sum + task.ms, 0)}ms in total`,
  )
}

try {
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const ms = Math.round(entry.duration)
      longTasks.push({ t: Math.round(entry.startTime), ms })
      console.info(`[boot +${Math.round(entry.startTime)}ms] long task ${ms}ms`)
    }
  }).observe({ entryTypes: ['longtask'] })
} catch {
  // No long-task observer in this engine: the timeline still tells the story.
}

try {
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) bootMark(`paint: ${entry.name}`)
  }).observe({ entryTypes: ['paint'] })
} catch {
  // Same.
}

globals.__zemBootMark = bootMark
globals.__zemBootSpan = bootSpan
globals.__zemBootReport = bootReport
