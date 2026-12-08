/**
 * Is there a Zem server on this machine? One answer for every surface.
 *
 * Every surface asks the `zem-web` host that served the page — the desktop
 * webview loads that same origin. Without a host — or from another machine —
 * the page cannot know anything local, so that is `absent` with a reason the UI
 * can state plainly.
 */

import { type LocalServerState } from './desktop'
import { probeHost, type HostProbe } from './host'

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

function fromProbe(probe: HostProbe): LocalDetection {
  if (probe.access === 'remote') return { state: 'absent', reason: 'remote' }
  if (probe.access === 'none') return { state: 'absent', reason: 'no-host' }
  return fromHostPayload(probe.payload)
}

/** Detect once, reusing the boot-time probe. */
export async function detectLocal(): Promise<LocalDetection> {
  return fromProbe(await probeHost())
}

/** Detect again, ignoring the cached probe. */
export async function refreshLocalDetection(): Promise<LocalDetection> {
  return fromProbe(await probeHost({ force: true }))
}
