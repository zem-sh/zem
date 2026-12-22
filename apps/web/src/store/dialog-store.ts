import { create } from 'zustand'
import type { KeySeq } from '@zem-sh/keybinding'
import type { PaneConfirmOptions } from '@zem-sh/pane'

interface ConfirmState {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  cancelLabel: string
  danger: boolean
  /** localStorage key backing the "don't show this again" checkbox, if offered. */
  dontShowAgainKey: string | null
  dontShowAgainLabel: string
}

interface KeyCaptureState {
  open: boolean
  /** Description of the binding being rebound, shown in the dialog. */
  label: string
  /** The binding's current keys, shown as the "current" value. */
  current: KeySeq
  /** Allow recording a lone modifier key (e.g. Control or Meta) as the chord. */
  allowModifiers: boolean
  /** Record one chord only; every new stroke replaces the previous one. */
  singleChord: boolean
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
  showConfirm: (opts: PaneConfirmOptions) => Promise<boolean>
  closeConfirm: (result: boolean) => void
  showTextEdit: (opts: { title?: string; label?: string; defaultValue: string; confirmLabel?: string }) => Promise<string | null>
  closeTextEdit: (result: string | null) => void
  /** Resolves with the recorded sequence, or null when cancelled. */
  showKeyCapture: (opts: {
    label: string
    current?: KeySeq
    allowModifiers?: boolean
    singleChord?: boolean
  }) => Promise<KeySeq | null>
  closeKeyCapture: (result: KeySeq | null) => void
}

let confirmResolve: ((value: boolean) => void) | null = null
let textEditResolve: ((value: string | null) => void) | null = null
let keyCaptureResolve: ((value: KeySeq | null) => void) | null = null

export const useDialogStore = create<DialogStore>((set) => ({
  confirm: {
    open: false,
    title: '',
    message: '',
    confirmLabel: 'Confirm',
    cancelLabel: 'Cancel',
    danger: false,
    dontShowAgainKey: null,
    dontShowAgainLabel: "Don't show this again",
  },
  textEdit: { open: false, title: '', label: '', defaultValue: '', confirmLabel: 'Save' },
  keyCapture: { open: false, label: '', current: [], allowModifiers: false, singleChord: false },

  showConfirm: ({
    title = '',
    message,
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    danger = false,
    dontShowAgainKey,
    dontShowAgainLabel = "Don't show this again",
  }) => {
    // The user already opted out of this confirmation: answer without a dialog.
    if (dontShowAgainKey && localStorage.getItem(dontShowAgainKey) === 'true') {
      return Promise.resolve(true)
    }
    return new Promise<boolean>((resolve) => {
      confirmResolve = resolve
      set({
        confirm: {
          open: true,
          title,
          message,
          confirmLabel,
          cancelLabel,
          danger,
          dontShowAgainKey: dontShowAgainKey ?? null,
          dontShowAgainLabel,
        },
      })
    })
  },

  closeConfirm: (result) => {
    confirmResolve?.(result)
    confirmResolve = null
    set({
      confirm: {
        open: false,
        title: '',
        message: '',
        confirmLabel: 'Confirm',
        cancelLabel: 'Cancel',
        danger: false,
        dontShowAgainKey: null,
        dontShowAgainLabel: "Don't show this again",
      },
    })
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

  showKeyCapture: ({ label, current = [], allowModifiers = false, singleChord = false }) => {
    return new Promise<KeySeq | null>((resolve) => {
      keyCaptureResolve = resolve
      set({ keyCapture: { open: true, label, current, allowModifiers, singleChord } })
    })
  },

  closeKeyCapture: (result) => {
    keyCaptureResolve?.(result)
    keyCaptureResolve = null
    set({ keyCapture: { open: false, label: '', current: [], allowModifiers: false, singleChord: false } })
  },
}))
