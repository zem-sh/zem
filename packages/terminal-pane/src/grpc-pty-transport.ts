import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { PtyTransport } from '@maal/terminal'

// State for gRPC PTY connection
interface GrpcPtyState {
  paneId: number | null
  connected: boolean
  cleanup: (() => void) | null
}

// Track all active transports for cleanup on app close
const activeTransports = new Map<number, GrpcPtyState>()

// Global cleanup on app close
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    for (const [, state] of activeTransports) {
      if (state.connected && state.paneId !== null) {
        invoke('stream_pty_close', { paneId: state.paneId }).catch(() => {})
      }
    }
    activeTransports.clear()
  })
}

// Create a PtyTransport backed by direct gRPC streaming via Tauri
export function createGrpcPtyTransport(
  fixedPaneId?: number,
  state: GrpcPtyState = { paneId: null, connected: false, cleanup: null }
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
      const paneId = fixedPaneId ?? (options as any).paneId ?? 0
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
      if (state.paneId !== null && state.paneId !== paneId) {
        invoke('stream_pty_close', { paneId: state.paneId }).catch(() => {})
      }

      // Register event listeners BEFORE init so we don't miss early events (e.g. scrollback replay)
      unlistenOutput = await listen<{ pane_id: number; data: number[] }>('pty-output', (event) => {
        if (event.payload.pane_id === paneId && onDataCallback) {
          const decoder = new TextDecoder()
          onDataCallback(decoder.decode(new Uint8Array(event.payload.data)))
        }
      })

      unlistenExit = await listen<{ pane_id: number; code: number }>('pty-exit', (event) => {
        if (event.payload.pane_id === paneId && onExitCallback) {
          onExitCallback(event.payload.code)
        }
      })

      unlistenError = await listen<{ pane_id: number; message: string }>('pty-error', (event) => {
        if (event.payload.pane_id === paneId && onErrorCallback) {
          onErrorCallback(event.payload.message)
        }
      })

      // Initialize PTY stream via Tauri
      await invoke('stream_pty_init', {
        paneId,
        cwd,
      })

      state.paneId = paneId
      state.connected = true
      state.cleanup = () => {
        unlistenOutput?.()
        unlistenExit?.()
        unlistenError?.()
        unlistenOutput = null
        unlistenExit = null
        unlistenError = null
      }

      activeTransports.set(paneId, state)

      // Notify connected
      onConnectCallback?.()
      options.callbacks?.onConnect?.()
    },

    disconnect: () => {
      if (state.paneId !== null) {
        invoke('stream_pty_close', { paneId: state.paneId }).catch(() => {})
        activeTransports.delete(state.paneId)
      }
      state.connected = false
      state.paneId = null
      state.cleanup?.()
      state.cleanup = null
      onDisconnectCallback?.()
    },

    sendInput: (data: string) => {
      if (state.paneId === null || !state.connected) return false
      invoke('stream_pty_input', {
        paneId: state.paneId,
        data: Array.from(new TextEncoder().encode(data)),
      }).catch(console.error)
      return true
    },

    resize: (cols: number, rows: number, meta?: Record<string, unknown>) => {
      if (state.paneId === null || !state.connected) return false
      invoke('stream_pty_resize', {
        paneId: state.paneId,
        cols,
        rows,
        widthPx: (meta as any)?.widthPx ?? cols * 8,
        heightPx: (meta as any)?.heightPx ?? rows * 16,
      }).catch(console.error)
      return true
    },

    isConnected: () => state.connected,

    destroy: () => {
      if (state.paneId !== null) {
        invoke('stream_pty_close', { paneId: state.paneId }).catch(() => {})
        activeTransports.delete(state.paneId)
      }
      state.connected = false
      state.paneId = null
      state.cleanup?.()
      state.cleanup = null
    },
  }
}
