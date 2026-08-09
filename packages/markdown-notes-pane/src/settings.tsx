import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

export interface NotesSettings {
  vimMode: boolean
  autoClose: boolean
  fontSize: number
  fontFamily: string
  autoSave: boolean
  yankEnabled: boolean
}

const defaults: NotesSettings = {
  vimMode: true,
  autoClose: true,
  fontSize: 13,
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  autoSave: true,
  yankEnabled: true,
}

type Listener = () => void

class NotesSettingsStore {
  private settings: NotesSettings = { ...defaults }
  private listeners = new Set<Listener>()

  get(): NotesSettings {
    return this.settings
  }

  set(partial: Partial<NotesSettings>): void {
    this.settings = { ...this.settings, ...partial }
    for (const fn of this.listeners) fn()
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }
}

export const settingsStore = new NotesSettingsStore()

const SettingsContext = createContext<NotesSettings>(defaults)

export function NotesSettingsProvider({ children }: { children: ReactNode }) {
  const [, setTick] = useState(0)

  useEffect(() => {
    const unsub = settingsStore.subscribe(() => setTick((n) => n + 1))
    return unsub
  }, [])

  return (
    <SettingsContext.Provider value={settingsStore.get()}>
      {children}
    </SettingsContext.Provider>
  )
}

export function useNotesSettings(): NotesSettings {
  return useContext(SettingsContext)
}
