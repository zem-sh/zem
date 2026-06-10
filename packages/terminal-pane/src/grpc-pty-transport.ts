import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { PtyTransport } from '@maal/terminal'

// State for gRPC PTY connection
interface GrpcPtyState {
  paneUuid: string | null
  connected: boolean
  cleanup: (() => void) | null
}

// Track all active transports for cleanup on app close
const activeTransports = new Map<string, GrpcPtyState>()

// Global cleanup on app close
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    for (const [, state] of activeTransports) {
      if (state.connected && state.paneUuid) {
        invoke('stream_pty_close', { paneUuid: state.paneUuid }).catch(() => {})
      }
    }
    activeTransports.clear()
  })
}

// Create a PtyTransport backed by direct gRPC streaming via Tauri
export function createGrpcPtyTransport(
  fixedPaneUuid?: string,
  state: GrpcPtyState = { paneUuid: null, connected: false, cleanup: null }
): PtyTransport {
  let onDataCallback: ((data: string) => void) | null = null
  let onExitCallback: ((code: number) => void) | null = null
  let onErrorCallback: ((message: string) => void) | null = null
  let onConnectCallback: (() => void) | null = null
  let onDisconnectCallback: (() => void) | null = null

  // Store unlisten functions
  let unlistenOutput: (() => void) | null = null
  let unlistenExit: (() => void) | null = null
  let unlistenError: (() => void) | null = null

  return {
    connect: async (options) => {
      const paneUuid = fixedPaneUuid ?? (options as any).paneId ?? 'default'
      const cwd = options.cwd

      // Store callbacks
      if (options.callbacks) {
        onDataCallback = options.callbacks.onData ?? null
        onExitCallback = options.callbacks.onExit ?? null
        onErrorCallback = options.callbacks.onError ?? null
        onConnectCallback = options.callbacks.onConnect ?? null
        onDisconnectCallback = options.callbacks.onDisconnect ?? null
      }

      // Close existing stream if any
      if (state.paneUuid && state.paneUuid !== paneUuid) {
        invoke('stream_pty_close', { paneUuid: state.paneUuid }).catch(() => {})
      }

      // Initialize PTY stream via Tauri
      await invoke('stream_pty_init', {
        paneUuid,
        cwd,
      })

      // Set up event listeners for output
      unlistenOutput = await listen<{ pane_uuid: string; data: number[] }>('pty-output', (event) => {
        if (event.payload.pane_uuid === paneUuid && onDataCallback) {
          const decoder = new TextDecoder()
          onDataCallback(decoder.decode(new Uint8Array(event.payload.data)))
        }
      })

      unlistenExit = await listen<{ pane_uuid: string; code: number }>('pty-exit', (event) => {
        if (event.payload.pane_uuid === paneUuid && onExitCallback) {
          onExitCallback(event.payload.code)
        }
      })

      unlistenError = await listen<{ pane_uuid: string; message: string }>('pty-error', (event) => {
        if (event.payload.pane_uuid === paneUuid && onErrorCallback) {
          onErrorCallback(event.payload.message)
        }
      })

      state.paneUuid = paneUuid
      state.connected = true
      state.cleanup = () => {
        unlistenOutput?.()
        unlistenExit?.()
        unlistenError?.()
        unlistenOutput = null
        unlistenExit = null
        unlistenError = null
      }

      activeTransports.set(paneUuid, state)

      // Notify connected
      onConnectCallback?.()
      options.callbacks?.onConnect?.()
    },

    disconnect: () => {
      if (state.paneUuid) {
        invoke('stream_pty_close', { paneUuid: state.paneUuid }).catch(() => {})
        activeTransports.delete(state.paneUuid)
      }
      state.connected = false
      state.paneUuid = null
      state.cleanup?.()
      state.cleanup = null
      onDisconnectCallback?.()
    },

    sendInput: (data: string) => {
      if (!state.paneUuid || !state.connected) return false
      invoke('stream_pty_input', {
        paneUuid: state.paneUuid,
        data: Array.from(new TextEncoder().encode(data)),
      }).catch(console.error)
      return true
    },

    resize: (cols: number, rows: number, meta?: Record<string, unknown>) => {
      if (!state.paneUuid || !state.connected) return false
      invoke('stream_pty_resize', {
        paneUuid: state.paneUuid,
        cols,
        rows,
        widthPx: (meta as any)?.widthPx ?? cols * 8,
        heightPx: (meta as any)?.heightPx ?? rows * 16,
      }).catch(console.error)
      return true
    },

    isConnected: () => state.connected,

    destroy: () => {
      if (state.paneUuid) {
        invoke('stream_pty_close', { paneUuid: state.paneUuid }).catch(() => {})
        activeTransports.delete(state.paneUuid)
      }
      state.connected = false
      state.paneUuid = null
      state.cleanup?.()
      state.cleanup = null
    },
  }
}
