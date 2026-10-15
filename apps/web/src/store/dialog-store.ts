import { create } from 'zustand'
import type { KeySeq } from '@zem-sh/keybinding'

interface ConfirmState {
  open: boolean
  title: string
  message: string
}

interface KeyCaptureState {
  open: boolean
  /** Description of the binding being rebound, shown in the dialog. */
  label: string
  /** The binding's current keys, shown as the "current" value. */
  current: KeySeq
}

interface TextEditState {
  open: boolean
  title: string
  label: string
  defaultValue: string
  confirmLabel: string
}

interface DialogStore {
  confirm: ConfirmState
  textEdit: TextEditState
  keyCapture: KeyCaptureState
  showConfirm: (opts: { title?: string; message: string }) => Promise<boolean>
  closeConfirm: (result: boolean) => void
  showTextEdit: (opts: { title?: string; label?: string; defaultValue: string; confirmLabel?: string }) => Promise<string | null>
  closeTextEdit: (result: string | null) => void
  /** Resolves with the recorded sequence, or null when cancelled. */
  showKeyCapture: (opts: { label: string; current?: KeySeq }) => Promise<KeySeq | null>
  closeKeyCapture: (result: KeySeq | null) => void
}

let confirmResolve: ((value: boolean) => void) | null = null
let textEditResolve: ((value: string | null) => void) | null = null
let keyCaptureResolve: ((value: KeySeq | null) => void) | null = null

export const useDialogStore = create<DialogStore>((set) => ({
  confirm: { open: false, title: '', message: '' },
  textEdit: { open: false, title: '', label: '', defaultValue: '', confirmLabel: 'Save' },
  keyCapture: { open: false, label: '', current: [] },

  showConfirm: ({ title = '', message }) => {
    return new Promise<boolean>((resolve) => {
      confirmResolve = resolve
      set({ confirm: { open: true, title, message } })
    })
  },

  closeConfirm: (result) => {
    confirmResolve?.(result)
    confirmResolve = null
    set({ confirm: { open: false, title: '', message: '' } })
  },

  showTextEdit: ({ title = '', label = '', defaultValue, confirmLabel = 'Save' }) => {
    return new Promise<string | null>((resolve) => {
      textEditResolve = resolve
      set({ textEdit: { open: true, title, label, defaultValue, confirmLabel } })
    })
  },

  closeTextEdit: (result) => {
    textEditResolve?.(result)
    textEditResolve = null
    set({ textEdit: { open: false, title: '', label: '', defaultValue: '', confirmLabel: 'Save' } })
  },

  showKeyCapture: ({ label, current = [] }) => {
    return new Promise<KeySeq | null>((resolve) => {
      keyCaptureResolve = resolve
      set({ keyCapture: { open: true, label, current } })
    })
  },

  closeKeyCapture: (result) => {
    keyCaptureResolve?.(result)
    keyCaptureResolve = null
    set({ keyCapture: { open: false, label: '', current: [] } })
  },
}))
