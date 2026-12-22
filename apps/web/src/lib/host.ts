/**
 * Is this page being served by `zem-web`, and is this browser on its machine?
 *
 * One same-origin request answers both — `GET /host/detect`:
 *
 *   200 + JSON      served by `zem-web`, and this peer is loopback: the host
 *                   surface (config, connections, server control, extension
 *                   install) is available.
 *   403             served by `zem-web`, but this browser is on another
 *                   machine: the app and its pane bundles work, the host
 *                   surface does not.
 *   anything else,  not `zem-web` — a static host, or the Vite dev server.
 *   or no answer    Every caller keeps its own fallback.
 *
 * There is no permission prompt, no user gesture and no cross-origin request:
 * the page and the host surface share an origin, so discovery is a plain
 * `fetch` that is safe to make while the app boots.
 */

import { bootMark } from './boot-log'

/** What the host surface allows this peer to do. */
export type HostAccess = 'local' | 'remote' | 'none'

export interface HostProbe {
  access: HostAccess
  /** The parsed `/host/detect` body, when the host answered one. */
  payload: unknown
}

const DETECT_PATH = '/host/detect'

/** How long to wait before asking again when nothing answered at all. */
const RETRY_DELAYS = [150, 400]

let cached: HostProbe | null = null
/**
 * The last attempt got no answer: refused, aborted mid-flight, or a 5xx from a
 * host that is up but busy. That says nothing about what served this page, so
 * it is never cached — the next probe runs again instead of inheriting it.
 */
let unanswered = false
let inflight: Promise<HostProbe> | null = null

/** Access as of the last probe, or null before it. */
function access(): HostAccess | null {
  return cached?.access ?? null
}

/**
 * Whether this page came from `zem-web` at all — true for a local and a remote
 * peer alike. Pane bundles are served either way; the browser needs them to run
 * the app.
 */
export function isServedByHost(): boolean {
  const value = access()
  return value === 'local' || value === 'remote'
}

/**
 * Whether this browser may use the host surface: read and write this machine's
 * config and connections, start and stop its server, install extensions.
 */
export function isHostLocal(): boolean {
  return access() === 'local'
}

/**
 * Probe the host, reusing the last answer unless `force` is set or that answer
 * was never confirmed. Concurrent callers share one request.
 */
export function probeHost(options: { force?: boolean } = {}): Promise<HostProbe> {
  if (cached && !options.force && !unanswered) return Promise.resolve(cached)
  if (!inflight) {
    inflight = run().finally(() => {
      inflight = null
    })
  }
  return inflight
}

/**
 * Whether the last probe actually reached something. False while every attempt
 * has failed, which is the one state in which "no host" must not be believed.
 */
export function isHostProbeSettled(): boolean {
  return cached !== null && !unanswered
}

/** One attempt: the answer, and whether it settles what served this page. */
async function attempt(): Promise<{ probe: HostProbe; settled: boolean }> {
  let response: Response
  try {
    response = await fetch(DETECT_PATH, { cache: 'no-store' })
  } catch {
    // Nothing answered — an aborted request while the page reloads, a refused
    // socket, a host that is restarting. Not evidence of anything.
    return { probe: { access: 'none', payload: null }, settled: false }
  }
  if (response.status === 403) {
    return { probe: { access: 'remote', payload: null }, settled: true }
  }
  if (!response.ok) {
    // A host that is up but overloaded answers 5xx; a host that is restarting
    // answers nothing. Neither means "this page has no host".
    return { probe: { access: 'none', payload: null }, settled: false }
  }
  // A static host answers an unknown path with the app's own HTML, so a body
  // that is not a detection result means "not zem-web" — an answer, and final.
  const payload = await response.json().catch(() => null)
  return isDetectionPayload(payload)
    ? { probe: { access: 'local', payload }, settled: true }
    : { probe: { access: 'none', payload: null }, settled: true }
}

async function run(): Promise<HostProbe> {
  for (let index = 0; ; index++) {
    const { probe, settled } = await attempt()
    bootMark(`host: probe attempt ${index + 1}`, `access=${probe.access} settled=${settled}`)
    if (settled) {
      cached = probe
      unanswered = false
      return probe
    }
    const delay = RETRY_DELAYS[index]
    if (delay === undefined) break
    await new Promise<void>((resolve) => setTimeout(resolve, delay))
  }
  // Nothing answered, even after retrying. A definitive answer from earlier
  // still stands — this page did come from a host — and stays in force until a
  // probe confirms or replaces it. With no earlier answer the page boots as if
  // no host served it, and the next probe is free to correct that.
  unanswered = true
  return cached ?? { access: 'none', payload: null }
}

function isDetectionPayload(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  const state = (value as { state?: unknown }).state
  return state === 'running' || state === 'installed' || state === 'absent'
}
