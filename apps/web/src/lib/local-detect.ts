/**
 * Is there a Zem server on this machine? One answer for every surface.
 *
 * The desktop shell asks its own process (IPC → `zem-web`'s detection); the
 * browser build asks the `zem-web` host that served the page. Without a host —
 * or from another machine — the browser cannot know anything local, so that is
 * `absent` with a reason the UI can state plainly.
 */

import { detectLocalServer, type LocalServerState } from './desktop'
import { probeHost, type HostProbe } from './host'
import { isTauri } from './platform'

export type LocalServerDetectionState = 'running' | 'installed' | 'absent'

export interface LocalDetection {
  state: LocalServerDetectionState
  version?: string
  host?: string
  port?: number
  /** The `zem` binary found on disk, when the server is installed but stopped. */
  binaryPath?: string
  /** Browser only: why nothing local could be reported. */
  reason?: 'no-host' | 'remote'
}

/** Flatten the host's JSON reply (the flat `zem_detect::LocalServer` shape). */
function fromHostPayload(payload: unknown): LocalDetection {
  const data = payload as Partial<LocalServerState> | null
  if (data?.state === 'running' || data?.state === 'installed') {
    return {
      state: data.state,
      version: data.version,
      host: data.host,
      port: data.port,
      binaryPath: data.binary_path,
    }
  }
  return { state: 'absent' }
}

function fromIpc(result: LocalServerState): LocalDetection {
  if (result.state === 'absent') return { state: 'absent' }
  return {
    state: result.state,
    version: result.version,
    host: result.host,
    port: result.port,
    binaryPath: result.binary_path,
  }
}

function fromProbe(probe: HostProbe): LocalDetection {
  if (probe.access === 'remote') return { state: 'absent', reason: 'remote' }
  if (probe.access === 'none') return { state: 'absent', reason: 'no-host' }
  return fromHostPayload(probe.payload)
}

async function detectViaIpc(): Promise<LocalDetection> {
  try {
    return fromIpc(await detectLocalServer())
  } catch {
    return { state: 'absent' }
  }
}

/**
 * Detect once, from whichever surface this is. In a browser this reuses the
 * boot-time probe; on desktop it is an IPC call into the shell.
 */
export async function detectLocal(): Promise<LocalDetection> {
  if (isTauri()) return detectViaIpc()
  return fromProbe(await probeHost())
}

/** Detect again, ignoring the cached probe. */
export async function refreshLocalDetection(): Promise<LocalDetection> {
  if (isTauri()) return detectViaIpc()
  return fromProbe(await probeHost({ force: true }))
}
