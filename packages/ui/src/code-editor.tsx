import { useEffect, useRef } from 'react'
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, placeholder as editorPlaceholder } from '@codemirror/view'
import { EditorState, StateEffect } from '@codemirror/state'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { syntaxHighlighting, defaultHighlightStyle, bracketMatching, foldGutter } from '@codemirror/language'
import { oneDark } from '@codemirror/theme-one-dark'
import { languages } from '@codemirror/language-data'

interface CodeEditorProps {
  value: string
  onChange?: (value: string) => void
  language?: string
  placeholder?: string
  readOnly?: boolean
  className?: string
  fullHeight?: boolean
}

export function CodeEditor({
  value,
  onChange,
  language,
  placeholder,
  readOnly = false,
  className = '',
  fullHeight = false,
}: CodeEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)

  useEffect(() => {
    if (!containerRef.current) return

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        history(),
        foldGutter(),
        bracketMatching(),
        highlightActiveLine(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        oneDark,
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.lineWrapping,
        readOnly ? EditorState.readOnly.of(true) : [],
        EditorView.updateListener.of((update) => {
          if (update.docChanged && onChange) {
            onChange(update.state.doc.toString())
          }
        }),
        placeholder ? editorPlaceholder(placeholder) : [],
      ],
    })

    const view = new EditorView({
      state,
      parent: containerRef.current,
    })

    viewRef.current = view

    const languageDescription = language && languages.find(description =>
      description.name.toLowerCase() === language.toLowerCase() ||
      description.alias.some(alias => alias.toLowerCase() === language.toLowerCase())
    )
    let destroyed = false
    if (languageDescription) {
      void languageDescription.load().then(support => {
        if (!destroyed) view.dispatch({ effects: StateEffect.appendConfig.of(support) })
      })
    }

    return () => {
      destroyed = true
      view.destroy()
      if (viewRef.current === view) viewRef.current = null
    }
  }, [language])

  useEffect(() => {
    const view = viewRef.current
    if (view && view.state.doc.toString() !== value) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: value },
      })
    }
  }, [value])

  return (
    <div
      ref={containerRef}
      className={`rounded-md border border-border overflow-hidden [&_.cm-editor]:h-full [&_.cm-editor]:min-h-0 [&_.cm-scroller]:overflow-auto ${fullHeight ? 'flex-1 min-h-0' : ''} ${className}`}
    />
  )
}
