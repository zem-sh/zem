import { useEffect, useRef, type RefObject } from 'react'
import { Annotation, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { vim } from '@replit/codemirror-vim'

const externalUpdate = Annotation.define<boolean>()

export function useMarkdownEditor(
  parentRef: RefObject<HTMLDivElement | null>,
  value: string,
  onChange: (value: string) => void,
  onSave: () => void,
) {
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onChange)
  const onSaveRef = useRef(onSave)
  onChangeRef.current = onChange
  onSaveRef.current = onSave

  useEffect(() => {
    const parent = parentRef.current
    if (!parent) return
    const view = new EditorView({
      state: EditorState.create({
        doc: value,
        extensions: [
          vim(),
          markdown(),
          EditorView.lineWrapping,
          EditorView.domEventHandlers({
            keydown: (_event, view) => {
              if ((_event.metaKey || _event.ctrlKey) && _event.key.toLowerCase() === 's') {
                _event.preventDefault()
                onSaveRef.current()
                return true
              }
              return false
            },
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some(transaction => transaction.annotation(externalUpdate))) {
              onChangeRef.current(update.state.doc.toString())
            }
          }),
        ],
      }),
      parent,
    })
    viewRef.current = view
    view.focus()
    return () => {
      view.destroy()
      viewRef.current = null
    }
  }, [parentRef])

  useEffect(() => {
    const view = viewRef.current
    if (!view || view.state.doc.toString() === value) return
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
      annotations: externalUpdate.of(true),
    })
  }, [value])

  return viewRef
}
