import { create } from 'zustand'
import type { AddonOperationDef } from './addon-cache'

export type AddonOperationDialogMode = 'run' | 'params'

export interface AddonOperationDialogRequest {
  id: number
  operation: AddonOperationDef | null
  operations: AddonOperationDef[]
  mode: AddonOperationDialogMode
  params: string
  sessionId: number | null
  paneId?: number | null
  role?: string | null
}

interface AddonOperationDialogStore {
  request: AddonOperationDialogRequest | null
  openOperation: (
    operation: AddonOperationDef,
    opts?: {
      mode?: AddonOperationDialogMode
      params?: string | Record<string, unknown>
      sessionId?: number | null
      paneId?: number | null
      role?: string | null
    },
  ) => void
  openOperationPicker: (
    operations: AddonOperationDef[],
    opts?: {
      sessionId?: number | null
      paneId?: number | null
      role?: string | null
    },
  ) => void
  closeOperation: () => void
}

let requestSequence = 0

function normalizeParams(params?: string | Record<string, unknown>): string {
  if (typeof params === 'string') return params
  if (params == null) return '{}'
  return JSON.stringify(params, null, 2)
}

export const useAddonOperationDialogStore = create<AddonOperationDialogStore>((set) => ({
  request: null,
  openOperation: (operation, opts) =>
    set({
      request: {
        id: ++requestSequence,
        operation,
        operations: [operation],
        mode: opts?.mode ?? 'run',
        params: normalizeParams(opts?.params),
        sessionId: opts?.sessionId ?? null,
        paneId: opts?.paneId ?? null,
        role: opts?.role ?? null,
      },
    }),
  openOperationPicker: (operations, opts) =>
    set({
      request: {
        id: ++requestSequence,
        operation: null,
        operations,
        mode: 'params',
        params: '{}',
        sessionId: opts?.sessionId ?? null,
        paneId: opts?.paneId ?? null,
        role: opts?.role ?? null,
      },
    }),
  closeOperation: () => set({ request: null }),
}))
