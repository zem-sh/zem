import type { PtyTransport } from '@zem/terminal'
import { client } from '@zem/lib/connect-client'

// State for gRPC PTY connection
interface GrpcPtyState {
  paneId: number | null
  connected: boolean
  controller: AbortController | null
}

// Track all active transports for cleanup on app close
const activeTransports = new Map<number, GrpcPtyState>()

// Global cleanup on app close
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    for (const [, state] of activeTransports) {
      if (state.connected && state.controller) {
        state.controller.abort()
      }
    }
    activeTransports.clear()
  })
}

// Create a PtyTransport backed by direct ConnectRPC bidi streaming
export function createGrpcPtyTransport(
  fixedPaneId?: number,
  state: GrpcPtyState = { paneId: null, connected: false, controller: null }
): PtyTransport {
  let onDataCallback: ((data: string) => void) | null = null
  let onExitCallback: ((code: number) => void) | null = null
  let onErrorCallback: ((message: string) => void) | null = null
  let onConnectCallback: (() => void) | null = null
  let onDisconnectCallback: (() => void) | null = null

  // Pending input queue for messages before stream is ready
  let inputQueue: Array<{ kind: string; data: Uint8Array }> = []
  let inputStream: WritableStreamDefaultWriter<any> | null = null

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
      if (state.paneId !== null && state.paneId !== paneId && state.controller) {
        state.controller.abort()
      }

      const controller = new AbortController()
      state.controller = controller
      state.paneId = paneId

      // Create input channel for sending messages to the stream
      const inputChannel = new TransformStream()
      inputStream = inputChannel.writable.getWriter()

      // Create the async generator that yields messages from the input channel
      async function* messageGenerator() {
        // Send init message first
        const initData = JSON.stringify({ cwd })
        yield {
          paneId,
          data: new TextEncoder().encode(initData),
          kind: "init",
        }

        // Forward queued messages
        for (const msg of inputQueue) {
          yield { paneId, data: msg.data, kind: msg.kind }
        }
        inputQueue = []

        // Read from the input channel
        const reader = inputChannel.readable.getReader()
        try {
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            yield { paneId, data: value.data, kind: value.kind }
          }
        } catch {
          // Stream closed
        }
      }

      // Start the bidi stream
      try {
        const stream = client.streamPane(messageGenerator())

        state.connected = true
        onConnectCallback?.()
        options.callbacks?.onConnect?.()

        // Read responses from the stream
        for await (const msg of stream) {
          if (controller.signal.aborted) break

          const kind = msg.kind
          const data = msg.data

          switch (kind) {
            case "output":
              onDataCallback?.(new TextDecoder().decode(data))
              break
            case "exit": {
              try {
                const exitData = JSON.parse(new TextDecoder().decode(data))
                onExitCallback?.(exitData.code ?? 0)
              } catch {
                onExitCallback?.(0)
              }
              break
            }
            case "error": {
              try {
                const errData = JSON.parse(new TextDecoder().decode(data))
                onErrorCallback?.(errData.message ?? "unknown error")
              } catch {
                onErrorCallback?.("unknown error")
              }
              break
            }
          }
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          onErrorCallback?.(String(e))
        }
      } finally {
        state.connected = false
        state.controller = null
        inputStream = null
        activeTransports.delete(paneId)
        onDisconnectCallback?.()
      }
    },

    disconnect: () => {
      if (state.controller) {
        state.controller.abort()
      }
      if (state.paneId !== null) {
        activeTransports.delete(state.paneId)
      }
      state.connected = false
      state.paneId = null
      state.controller = null
      inputStream = null
      onDisconnectCallback?.()
    },

    sendInput: (data: string) => {
      if (state.paneId === null || !state.connected || !inputStream) {
        // Queue for later
        inputQueue.push({ kind: "input", data: new TextEncoder().encode(data) })
        return true
      }
      inputStream.write({ kind: "input", data: new TextEncoder().encode(data) }).catch(console.error)
      return true
    },

    resize: (cols: number, rows: number, meta?: Record<string, unknown>) => {
      if (state.paneId === null || !state.connected || !inputStream) {
        inputQueue.push({
          kind: "resize",
          data: new TextEncoder().encode(JSON.stringify({
            cols,
            rows,
            widthPx: (meta as any)?.widthPx ?? cols * 8,
            heightPx: (meta as any)?.heightPx ?? rows * 16,
          })),
        })
        return true
      }
      inputStream.write({
        kind: "resize",
        data: new TextEncoder().encode(JSON.stringify({
          cols,
          rows,
          widthPx: (meta as any)?.widthPx ?? cols * 8,
          heightPx: (meta as any)?.heightPx ?? rows * 16,
        })),
      }).catch(console.error)
      return true
    },

    isConnected: () => state.connected,

    destroy: () => {
      if (state.controller) {
        state.controller.abort()
      }
      if (state.paneId !== null) {
        activeTransports.delete(state.paneId)
      }
      state.connected = false
      state.paneId = null
      state.controller = null
      inputStream = null
    },
  }
}
