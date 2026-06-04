import { useEffect, useRef, useCallback } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { InlineInput } from '../types'

interface UseExplorerKeyboardOptions {
  isFocused: boolean
  rootRef: React.RefObject<HTMLDivElement | null>
  entriesContainerRef: React.RefObject<HTMLDivElement | null>
  selectedPath: string | null
  selectedPaths: Set<string>
  selectMode: boolean
  currentPath: string | null
  setSelectedPath: (path: string | null) => void
  setSelectedPaths: (paths: Set<string>) => void
  setSelectMode: (mode: boolean) => void
  setShowHidden: (fn: (prev: boolean) => boolean) => void
  setInlineInput: (input: InlineInput | null) => void
  setNotif: (msg: string | null) => void
  loadDirectory: (path: string, addToHistory?: boolean) => void
  goUp: () => void
  goBack: () => void
  goForward: () => void
  goHome: () => void
}

export function useExplorerKeyboard({
  isFocused,
  rootRef,
  entriesContainerRef,
  selectedPath,
  selectedPaths,
  selectMode,
  currentPath,
  setSelectedPath,
  setSelectedPaths,
  setSelectMode,
  setShowHidden,
  setInlineInput,
  setNotif,
  loadDirectory,
  goUp,
  goBack,
  goForward,
  goHome,
}: UseExplorerKeyboardOptions) {
  const selectedPathRef = useRef(selectedPath)
  selectedPathRef.current = selectedPath
  const selectedPathsRef = useRef(selectedPaths)
  selectedPathsRef.current = selectedPaths
  const currentPathRef = useRef(currentPath)
  currentPathRef.current = currentPath
  const selectModeRef = useRef(selectMode)
  selectModeRef.current = selectMode
  const selectAnchorRef = useRef(-1)
  const selectBaseRef = useRef(new Set<string>())
  const ggTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const notifTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const showNotif = useCallback((msg: string) => {
    setNotif(msg)
    if (notifTimer.current) clearTimeout(notifTimer.current)
    notifTimer.current = setTimeout(() => setNotif(null), 2500)
  }, [setNotif])

  const exitSelectMode = useCallback(() => {
    setSelectMode(false)
    selectModeRef.current = false
  }, [setSelectMode])

  const onKeyRef = useRef<(e: KeyboardEvent) => void>(null!)

  onKeyRef.current = (e: KeyboardEvent) => {
    if (e.defaultPrevented) return
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
    if (e.metaKey) return

    const root = rootRef.current
    if (!root || !root.isConnected) return
    const container = root.querySelector<HTMLElement>('[data-entries-container]')
    if (!container) return

    const selPath = selectedPathRef.current
    const rows = container.querySelectorAll<HTMLElement>('[data-path]')

    let curIndex = -1
    if (selPath) {
      for (let i = 0; i < rows.length; i++) {
        if (rows[i].dataset.path === selPath) { curIndex = i; break }
      }
    }

    const pick = (index: number) => {
      if (!rows.length) return
      const i = Math.max(0, Math.min(index, rows.length - 1))
      const path = rows[i]?.dataset.path
      if (path) setSelectedPath(path)
    }

    if (e.ctrlKey) {
      if (e.key === 'd') { e.preventDefault(); e.stopPropagation(); if (rows.length) pick(curIndex + Math.ceil(rows.length / 2)); return }
      if (e.key === 'u') { e.preventDefault(); e.stopPropagation(); if (rows.length) pick(curIndex - Math.ceil(rows.length / 2)); return }
      return
    }
    if (e.altKey) return

    let handled = false

    switch (e.key) {
      case 'j':
        if (rows.length) {
          const next = curIndex + 1
          if (selectModeRef.current && curIndex >= 0) {
            pick(next)
            const from = Math.min(selectAnchorRef.current, next)
            const to = Math.max(selectAnchorRef.current, next)
            const nextSet = new Set(selectBaseRef.current)
            for (let i = from; i <= to; i++) {
              const p = rows[i]?.dataset.path
              if (p) nextSet.add(p)
            }
            setSelectedPaths(nextSet)
          } else {
            pick(next)
          }
        }
        handled = true
        break
      case 'k':
        if (rows.length) {
          const prevIdx = curIndex - 1
          if (selectModeRef.current && curIndex >= 0) {
            pick(prevIdx)
            const from = Math.min(selectAnchorRef.current, prevIdx)
            const to = Math.max(selectAnchorRef.current, prevIdx)
            const nextSet = new Set(selectBaseRef.current)
            for (let i = from; i <= to; i++) {
              const p = rows[i]?.dataset.path
              if (p) nextSet.add(p)
            }
            setSelectedPaths(nextSet)
          } else {
            pick(prevIdx)
          }
        }
        handled = true
        break
      case 'l':
      case 'Enter':
        if (rows.length && curIndex >= 0) rows[curIndex].click()
        handled = true
        break
      case 'h':
        goUp()
        handled = true
        break
      case 'o':
        if (rows.length && curIndex >= 0) {
          rows[curIndex].querySelector<HTMLElement>('[data-chevron]')?.click()
        }
        handled = true
        break
      case 'g':
        if (rows.length) {
          if (ggTimerRef.current) {
            clearTimeout(ggTimerRef.current)
            ggTimerRef.current = null
            pick(0)
          } else {
            ggTimerRef.current = setTimeout(() => { ggTimerRef.current = null }, 400)
          }
        }
        handled = true
        break
      case 'G':
        if (rows.length) pick(rows.length - 1)
        handled = true
        break
      case 'H':
        goBack()
        handled = true
        break
      case 'L':
        goForward()
        handled = true
        break
      case 'r':
        if (currentPathRef.current) loadDirectory(currentPathRef.current, false)
        handled = true
        break
      case '~':
        goHome()
        handled = true
        break
      case '-':
      case '_':
        goUp()
        handled = true
        break
      case ' ':
      case 'v':
        if (rows.length) {
          const path = selectedPathRef.current
          if (path) {
            const next = new Set(selectedPathsRef.current)
            if (next.has(path)) next.delete(path)
            else next.add(path)
            setSelectedPaths(next)
          }
        }
        handled = true
        break
      case 'V':
        if (rows.length && curIndex >= 0) {
          selectAnchorRef.current = curIndex
          selectBaseRef.current = new Set(selectedPaths)
          const curPath = rows[curIndex]?.dataset.path
          if (curPath) selectBaseRef.current.add(curPath)
          setSelectMode(true)
          selectModeRef.current = true
          setSelectedPaths(new Set(selectBaseRef.current))
        }
        handled = true
        break
      case 'Escape':
        if (selectModeRef.current) {
          exitSelectMode()
        } else {
          setSelectedPaths(new Set())
        }
        handled = true
        break
      case '.':
        setShowHidden(prev => !prev)
        handled = true
        break
      case 'd':
        deleteSelected()
        handled = true
        break
      case 'n':
        setInlineInput({ mode: 'create' })
        handled = true
        break
      case 'R': {
        const path = selectedPathRef.current
        if (path) {
          const name = path.split('/').pop() || ''
          setInlineInput({ mode: 'rename', path, name })
        }
        handled = true
        break
      }
      case 'c': {
        const paths = selectedPathsRef.current.size > 0
          ? Array.from(selectedPathsRef.current)
          : selectedPathRef.current ? [selectedPathRef.current] : []
        if (paths.length) {
          invoke("copy_to_clipboard", { paths })
          const itemLabel = paths.length === 1 ? 'item' : 'items'
          showNotif(`Copied ${paths.length} ${itemLabel}`)
        }
        exitSelectMode()
        handled = true
        break
      }
      case 'x': {
        const paths = selectedPathsRef.current.size > 0
          ? Array.from(selectedPathsRef.current)
          : selectedPathRef.current ? [selectedPathRef.current] : []
        if (paths.length) {
          invoke("cut_to_clipboard", { paths })
          const itemLabel = paths.length === 1 ? 'item' : 'items'
          showNotif(`Cut ${paths.length} ${itemLabel}`)
        }
        exitSelectMode()
        handled = true
        break
      }
      case 'p':
        if (currentPathRef.current) {
          const dest = currentPathRef.current
          invoke("paste_clipboard", { destDir: dest })
            .then((msg: unknown) => {
              showNotif(msg as string)
              exitSelectMode()
              setSelectedPaths(new Set())
              if (currentPathRef.current) loadDirectory(currentPathRef.current, false)
            })
        }
        handled = true
        break
      case 'u':
        invoke("undo")
          .then((msg: unknown) => {
            showNotif(msg as string)
            exitSelectMode()
            setSelectedPaths(new Set())
            if (currentPathRef.current) loadDirectory(currentPathRef.current, false)
          })
        handled = true
        break
    }

    if (handled) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  const deleteSelected = useCallback(async () => {
    const paths = selectedPathsRef.current.size > 0
      ? Array.from(selectedPathsRef.current)
      : selectedPathRef.current ? [selectedPathRef.current] : []
    if (paths.length === 0) return

    for (const p of paths) {
      try { await invoke("delete_entry", { path: p }) }
      catch (e) { console.error('Delete failed:', e) }
    }
    setSelectedPaths(new Set())
    exitSelectMode()
    const itemLabel = paths.length === 1 ? 'item' : 'items'
    showNotif(`Deleted ${paths.length} ${itemLabel}`)
    if (currentPathRef.current) {
      loadDirectory(currentPathRef.current, false)
    }
  }, [entriesContainerRef, setSelectedPaths, exitSelectMode, showNotif, loadDirectory])

  useEffect(() => {
    if (!isFocused) return
    let handler: ((e: KeyboardEvent) => void) | null = null
    const timer = setTimeout(() => {
      handler = (e: KeyboardEvent) => onKeyRef.current(e)
      window.addEventListener('keydown', handler, { capture: true })
    }, 0)
    return () => {
      clearTimeout(timer)
      if (handler) window.removeEventListener('keydown', handler, { capture: true })
    }
  }, [isFocused])

  useEffect(() => {
    return () => {
      if (ggTimerRef.current) clearTimeout(ggTimerRef.current)
    }
  }, [])

  return { deleteSelected, showNotif }
}
