import { create } from 'zustand'

/**
 * Health of the pane system for the active server.
 *
 * `unknown` before the pane catalog has been synced (e.g. no server connected),
 * so the notice never appears on the welcome screen or while disconnected.
 */
export type PaneSystemStatus =
  | 'unknown'
  | 'ok'
  | 'core-addon-missing'
  | 'core-extension-missing'

interface PaneStatusState {
  status: PaneSystemStatus
  /** True while the host is downloading the core extension. */
  installing: boolean
  /** Last install failure, shown under the notice. */
  error: string | null
  setStatus: (status: PaneSystemStatus) => void
  setInstalling: (installing: boolean) => void
  setError: (error: string | null) => void
}

export const usePaneStatusStore = create<PaneStatusState>((set) => ({
  status: 'unknown',
  installing: false,
  error: null,
  setStatus: (status) => set({ status }),
  setInstalling: (installing) => set({ installing }),
  setError: (error) => set({ error }),
}))
