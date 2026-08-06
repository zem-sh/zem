import { useCallback, useEffect, useRef, useState } from 'react'
import { usePane, type PaneComponentProps, type PaneLaunchSchema } from '@zem/pane'
import { useMarkdownEditor } from './editor'
import styles from './styles.css?inline'

if (typeof document !== 'undefined' && !document.querySelector('[data-pane-css="markdown-notes"]')) {
  const style = document.createElement('style')
  style.textContent = styles
  style.setAttribute('data-pane-css', 'markdown-notes')
  document.head.appendChild(style)
}

const paneRegistry = (window as any).__zemPaneRegistry

interface NoteSummary { id: string; name: string; updated_at: number; path?: string }
interface NoteDocument { id: string; name: string; content: string; updated_at?: number; path?: string }
interface NotesApi {
  runPaneQuery: (paneKind: string, query: string, params?: string, paneId?: number) => Promise<unknown>
  runPaneMutation: (paneKind: string, mutation: string, params?: string, paneId?: number) => Promise<unknown>
}

let addonApi: NotesApi = { runPaneQuery: async () => null, runPaneMutation: async () => null }
export function setAddonApi(api: NotesApi) { addonApi = api }

const storageLabels = { database: 'Database', disk: 'Disk' } as const

type StorageKind = keyof typeof storageLabels
interface NotesState { storage: StorageKind; directory: string; noteId: string; noteName: string }

function parseState(params?: Record<string, unknown>): Partial<NotesState> {
  const saved = params?.notes
  const launch = params?.launch
  const merged = {
    ...(launch && typeof launch === 'object' ? launch as Partial<NotesState> : {}),
    ...(saved && typeof saved === 'object' ? saved as Partial<NotesState> : {}),
  }
  return merged
}

function operation<T>(method: 'query' | 'mutation', name: string, payload: Record<string, unknown>, paneId: number) {
  const fn = method === 'query' ? addonApi.runPaneQuery : addonApi.runPaneMutation
  return fn('notes', name, JSON.stringify(payload), paneId) as Promise<T>
}

function slugify(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'untitled'
}

function nowLabel(status: string) { return status }

export function MarkdownNotesPane({ paneId, isFocused, params }: PaneComponentProps) {
  const saved = parseState(params)
  const [storage, setStorage] = useState<StorageKind>(saved.storage === 'disk' ? 'disk' : 'database')
  const [directory, setDirectory] = useState(saved.directory || '')
  const [notes, setNotes] = useState<NoteSummary[]>([])
  const [noteId, setNoteId] = useState(saved.noteId || '')
  const [noteName, setNoteName] = useState(saved.noteName || 'Untitled')
  const [content, setContent] = useState('')
  const [dirty, setDirty] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('Loading notes…')
  const [error, setError] = useState<string | null>(null)
  const [showDirectory, setShowDirectory] = useState(false)
  const initialRestoreRef = useRef(true)
  const saveGenerationRef = useRef(0)
  const editorHostRef = useRef<HTMLDivElement>(null)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const contentRef = useRef(content)
  const noteIdRef = useRef(noteId)
  const noteNameRef = useRef(noteName)
  const storageRef = useRef(storage)
  const directoryRef = useRef(directory)
  contentRef.current = content
  noteIdRef.current = noteId
  noteNameRef.current = noteName
  storageRef.current = storage
  directoryRef.current = directory

  const { rootRef } = usePane(paneId, isFocused, () => editorHostRef.current?.focus(), (action) => {
    if (action === 'save') saveRef.current().catch(() => {})
    if (action === 'new-note') createNote()
  })

  const persistState = useCallback(async (next: Partial<NotesState> = {}) => {
    const state = {
      storage: storageRef.current,
      directory: directoryRef.current,
      noteId: noteIdRef.current,
      noteName: noteNameRef.current,
      ...next,
    }
    try {
      await operation('mutation', 'save_state', { state }, paneId)
    } catch {
      // State persistence should not interrupt editing.
    }
  }, [paneId])

  const loadNotes = useCallback(async (kind = storageRef.current, dir = directoryRef.current) => {
    setLoading(true); setError(null)
    try {
      const result = await operation<{ notes: NoteSummary[] }>('query', 'list_notes', { storage: kind, directory: dir }, paneId)
      setNotes(result?.notes ?? [])
      setStatus(`${result?.notes?.length ?? 0} notes`)
    } catch (e) {
      setError(String(e)); setNotes([]); setStatus('Unable to load notes')
    } finally { setLoading(false) }
  }, [paneId])

  const loadNote = useCallback(async (id: string, name?: string) => {
    if (!id) return
    if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null }
    saveGenerationRef.current += 1
    setLoading(true); setError(null)
    try {
      const result = await operation<NoteDocument>('query', 'read_note', { storage: storageRef.current, directory: directoryRef.current, id, path: storageRef.current === 'disk' ? id : undefined }, paneId)
      setNoteId(result.id || id)
      setNoteName(result.name || name || 'Untitled')
      setContent(result.content || '')
      setDirty(false)
      setStatus('Saved')
      await persistState({ noteId: result.id || id, noteName: result.name || name || 'Untitled' })
    } catch (e) { setError(String(e)); setStatus('Could not open note')
    } finally { setLoading(false) }
  }, [paneId, persistState])

  const save = useCallback(async () => {
    if (saving || !noteNameRef.current.trim()) return
    setSaving(true); setError(null); setStatus('Saving…')
    const generation = saveGenerationRef.current
    const snapshot = contentRef.current
    const kind = storageRef.current
    const name = noteNameRef.current.trim()
    const id = kind === 'disk'
      ? (noteIdRef.current || '')
      : (noteIdRef.current || slugify(name))
    try {
      const result = await operation<NoteDocument>('mutation', 'save_note', {
        storage: kind,
        directory: directoryRef.current,
        id,
        path: kind === 'disk' ? id : undefined,
        name,
        content: snapshot,
      }, paneId)
      setNoteId(result.id || id)
      setNoteName(result.name || name)
      if (generation === saveGenerationRef.current && snapshot === contentRef.current) setDirty(false)
      setStatus(`Saved ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`)
      await loadNotes(kind, directoryRef.current)
      await persistState({ noteId: result.id || id, noteName: result.name || name })
    } catch (e) { setError(String(e)); setStatus('Save failed')
    } finally { setSaving(false) }
  }, [loadNotes, paneId, persistState, saving])

  const saveRef = useRef(save)
  saveRef.current = save
  useMarkdownEditor(editorHostRef, content, (value) => { setContent(value); setDirty(true); setStatus('Unsaved changes') }, () => saveRef.current())

  useEffect(() => {
    loadNotes().then(() => {
      const restoreId = saved.noteId
      if (initialRestoreRef.current && restoreId) {
        initialRestoreRef.current = false
        loadNote(restoreId, saved.noteName).catch(() => {})
      } else {
        initialRestoreRef.current = false
      }
    }).catch(() => {})
  }, [loadNotes, loadNote, saved.noteId, saved.noteName])

  useEffect(() => {
    if (!dirty) return
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => { saveRef.current().catch(() => {}) }, 900)
    return () => { if (saveTimerRef.current) clearTimeout(saveTimerRef.current) }
  }, [content, dirty])

  const createNote = () => {
    if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null }
    saveGenerationRef.current += 1
    const name = 'Untitled'
    setNoteId(''); setNoteName(name); setContent('# Untitled\n\n'); setDirty(true); setStatus('New note'); setError(null)
  }

  const switchStorage = async (kind: StorageKind) => {
    if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null }
    saveGenerationRef.current += 1
    setStorage(kind); storageRef.current = kind; setNoteId(''); setNoteName('Untitled'); setContent(''); setDirty(false)
    await persistState({ storage: kind, noteId: '', noteName: 'Untitled' })
    await loadNotes(kind, directoryRef.current)
  }

  const selectNote = (id: string) => {
    const note = notes.find(item => item.id === id)
    loadNote(id, note?.name).catch(() => {})
  }

  return (
    <div ref={rootRef} className="notes-pane-root w-full h-full min-h-0 flex flex-col text-xs text-foreground">
      <div className="notes-toolbar shrink-0 flex items-center gap-1.5 px-2 py-1.5 border-b border-border">
        <button type="button" onClick={createNote} title="New note" className="h-7 px-2 rounded border border-border text-muted-foreground hover:text-foreground hover:bg-accent transition-colors">＋ New</button>
        <select value={noteId} onChange={e => selectNote(e.target.value)} disabled={loading || notes.length === 0} aria-label="Select note" className="notes-select max-w-40 truncate h-7 rounded border border-border px-2 bg-transparent"><option value="">{loading ? 'Loading…' : notes.length ? 'Select note…' : 'New note'}</option>{notes.map(note => <option key={note.id} value={note.id}>{note.name}</option>)}</select>
        <input value={noteName} onChange={e => { setNoteName(e.target.value); setDirty(true) }} onBlur={() => persistState({ noteName })} aria-label="Note name" className="min-w-0 flex-1 h-7 px-2 rounded border border-border bg-transparent font-medium outline-none focus:border-primary" />
        <select value={storage} onChange={e => switchStorage(e.target.value as StorageKind)} aria-label="Storage" className="notes-select h-7 px-2 rounded border border-border text-muted-foreground">
          <option value="database">Database</option><option value="disk">Disk</option>
        </select>
        <button type="button" onClick={() => save().catch(() => {})} disabled={saving || !dirty} title="Save note" className="h-7 px-2.5 rounded bg-primary text-primary-foreground disabled:opacity-40 hover:brightness-110 transition">{saving ? '…' : 'Save'}</button>
      </div>
      {storage === 'disk' && showDirectory && (
        <div className="shrink-0 flex items-center gap-2 px-2 py-1 border-b border-border text-muted-foreground">
          <span className="text-[10px] uppercase tracking-widest">Directory</span>
          <input value={directory} onChange={e => setDirectory(e.target.value)} onBlur={() => { directoryRef.current = directory; persistState({ directory }); loadNotes('disk', directory).catch(() => {}) }} placeholder="Project directory" className="min-w-0 flex-1 bg-transparent outline-none border-b border-border focus:border-primary" />
          <button type="button" onClick={() => setShowDirectory(v => !v)} className="text-[11px] hover:text-foreground">{showDirectory ? 'Hide' : 'Edit'}</button>
        </div>
      )}
      <div className="flex-1 min-h-0 notes-editor" ref={editorHostRef} />
      <div className="shrink-0 flex items-center gap-2 px-2 py-1.5 border-t border-border text-muted-foreground">
        <span className="text-[10px] uppercase tracking-widest text-primary/80">{storageLabels[storage]}</span>
        <span className="truncate">{nowLabel(error || status)}</span>
        <span className="ml-auto">{dirty ? '● unsaved' : '✓ saved'} · Vim</span>
      </div>
    </div>
  )
}

export const markdownNotesLaunchSchema: PaneLaunchSchema = {
  fields: [{ type: 'select', key: 'storage', label: 'Storage', description: 'Where new notes are saved', value: 'database', options: [{ value: 'database', label: 'Database' }, { value: 'disk', label: 'Disk' }], onChange: () => {} }, { type: 'text', key: 'directory', label: 'Disk directory', description: 'Defaults to the project directory', value: '', placeholder: '/path/to/notes', onChange: () => {} }],
}

export function register(): void {
  paneRegistry.register({
    kind: 'notes',
    title: 'Markdown Notes',
    icon: ({ className }: { className?: string }) => <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M5 3h10l4 4v14H5z"/><path d="M15 3v5h5M8 12h8M8 16h6"/></svg>,
    component: MarkdownNotesPane,
    launchSchema: markdownNotesLaunchSchema,
    contextMenuActions: (paneId: number) => [{ label: 'Save note', shortcut: '⌘S', action: () => window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'save' } })) }, { label: 'New note', shortcut: 'n', action: () => window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'new-note' } })) }],
    registerBindings() { return [{ id: 'new-notes', keys: [{ key: 'n', meta: true, shift: true }], description: 'New Markdown Notes pane', action: () => window.dispatchEvent(new CustomEvent('pane:new-tile', { detail: { kind: 'notes' } })) }] },
  })
}

export function unregister(): void { paneRegistry.unregister('notes') }
export const registerMarkdownNotesPane = register
