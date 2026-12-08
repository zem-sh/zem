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

/** What the host surface allows this peer to do. */
export type HostAccess = 'local' | 'remote' | 'none'

export interface HostProbe {
  access: HostAccess
  /** The parsed `/host/detect` body, when the host answered one. */
  payload: unknown
}

const DETECT_PATH = '/host/detect'

let cached: HostProbe | null = null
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
 * Probe the host, reusing the first answer unless `force` is set. Concurrent
 * callers share one request.
 */
export function probeHost(options: { force?: boolean } = {}): Promise<HostProbe> {
  if (cached && !options.force) return Promise.resolve(cached)
  if (!inflight) {
    inflight = run().finally(() => {
      inflight = null
    })
  }
  return inflight
}

async function run(): Promise<HostProbe> {
  let result: HostProbe
  try {
    const response = await fetch(DETECT_PATH, { cache: 'no-store' })
    if (response.status === 403) {
      result = { access: 'remote', payload: null }
    } else if (!response.ok) {
      result = { access: 'none', payload: null }
    } else {
      // A static host answers an unknown path with the app's own HTML, so a
      // body that is not a detection result means "not zem-web" too.
      const payload = await response.json().catch(() => null)
      result = isDetectionPayload(payload)
        ? { access: 'local', payload }
        : { access: 'none', payload: null }
    }
  } catch {
    result = { access: 'none', payload: null }
  }
  cached = result
  return result
}

function isDetectionPayload(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  const state = (value as { state?: unknown }).state
  return state === 'running' || state === 'installed' || state === 'absent'
}
