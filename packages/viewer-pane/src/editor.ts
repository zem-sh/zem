import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { Annotation, Compartment, EditorState } from '@codemirror/state'
import { defaultHighlightStyle, HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { tags as t } from '@lezer/highlight'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { EditorView, keymap } from '@codemirror/view'

const externalUpdate = Annotation.define<boolean>()

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.typeName], color: 'var(--primary)', fontWeight: '600' },
  { tag: [t.string, t.special(t.string), t.regexp], color: 'var(--accent)' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--muted-foreground)', fontStyle: 'italic' },
  { tag: [t.number, t.bool, t.atom, t.null], color: 'var(--secondary)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--primary)' },
  { tag: [t.variableName, t.propertyName], color: 'var(--foreground)' },
  { tag: [t.operator, t.punctuation, t.bracket], color: 'var(--muted-foreground)' },
])

function languageDescription(language: string) {
  const normalized = language.toLowerCase()
  return languages.find(lang =>
    lang.name.toLowerCase() === normalized || lang.alias?.some(alias => alias.toLowerCase() === normalized),
  )
}

export function useCodeEditor(
  parentRef: RefObject<HTMLDivElement | null>,
  value: string,
  language: string,
  editable: boolean,
  onChange: (value: string) => void,
) {
  const viewRef = useRef<EditorView | null>(null)
  const languageCompartmentRef = useRef(new Compartment())
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const extensions = useMemo(() => [
    history(),
    keymap.of([...defaultKeymap, ...historyKeymap]),
    syntaxHighlighting(highlight),
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    EditorView.lineWrapping,
    EditorView.editable.of(editable),
    languageCompartmentRef.current.of([]),
    EditorView.updateListener.of(update => {
      if (update.docChanged && !update.transactions.some(transaction => transaction.annotation(externalUpdate))) {
        onChangeRef.current(update.state.doc.toString())
      }
    }),
    EditorView.theme({
      '&': { height: '100%', backgroundColor: 'transparent' },
      '.cm-scroller': { overflow: 'auto', fontFamily: 'var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)' },
      '.cm-content': { padding: '18px 20px 48px', caretColor: 'var(--primary)' },
      '.cm-line': { lineHeight: '1.55' },
      '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--muted-foreground)', border: '0' },
      '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--primary) 7%, transparent)' },
      '.cm-selectionBackground': { backgroundColor: 'color-mix(in srgb, var(--primary) 42%, transparent)' },
    }),
  ], [editable])

  useEffect(() => {
    const parent = parentRef.current
    if (!parent) return
    const view = new EditorView({ state: EditorState.create({ doc: value, extensions }), parent })
    viewRef.current = view
    return () => {
      view.destroy()
      viewRef.current = null
    }
  }, [parentRef, extensions])

  useEffect(() => {
    const view = viewRef.current
    if (!view || view.state.doc.toString() === value) return
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value }, annotations: externalUpdate.of(true) })
  }, [value])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const description = languageDescription(language)
    let cancelled = false
    void (description ? description.load() : Promise.resolve([])).then(extension => {
      if (!cancelled && viewRef.current === view) {
        view.dispatch({ effects: languageCompartmentRef.current.reconfigure(extension) })
      }
    }).catch(() => {})
    return () => { cancelled = true }
  }, [language])

  return viewRef
}
