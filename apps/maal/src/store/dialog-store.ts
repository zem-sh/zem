import { create } from 'zustand'

interface ConfirmState {
  open: boolean
  title: string
  message: string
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
  showConfirm: (opts: { title?: string; message: string }) => Promise<boolean>
  closeConfirm: (result: boolean) => void
  showTextEdit: (opts: { title?: string; label?: string; defaultValue: string; confirmLabel?: string }) => Promise<string | null>
  closeTextEdit: (result: string | null) => void
}

let confirmResolve: ((value: boolean) => void) | null = null
let textEditResolve: ((value: string | null) => void) | null = null

export const useDialogStore = create<DialogStore>((set) => ({
  confirm: { open: false, title: '', message: '' },
  textEdit: { open: false, title: '', label: '', defaultValue: '', confirmLabel: 'Save' },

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
}))
