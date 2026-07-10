import { useState, useCallback, useEffect, useRef } from 'react'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel } from '@/components/ui/field'
import { useDialogStore } from '@/store/dialog-store'

export function TextEditDialog() {
  const { textEdit, closeTextEdit } = useDialogStore()
  const [value, setValue] = useState(textEdit.defaultValue)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (textEdit.open) {
      setValue(textEdit.defaultValue)
      setTimeout(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      }, 0)
    }
  }, [textEdit.open, textEdit.defaultValue])

  const handleSubmit = useCallback(() => {
    const trimmed = value.trim()
    if (trimmed) closeTextEdit(trimmed)
  }, [value, closeTextEdit])

  const handleCancel = useCallback(() => {
    closeTextEdit(null)
  }, [closeTextEdit])

  return (
    <Dialog open={textEdit.open} onOpenChange={(o) => { if (!o) handleCancel() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-sm">
        {textEdit.title &&
          <DialogTitle>{textEdit.title}</DialogTitle>
        }
        <Field>{textEdit.label &&
          <FieldLabel>{textEdit.label}</FieldLabel>
        }
          <Input
            ref={inputRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleSubmit() }}
          />
        </Field>
        <DialogFooter>
          <Button variant="outline" className='flex-1' onClick={handleCancel}>Cancel</Button>
          <Button onClick={handleSubmit} className='flex-1' disabled={!value.trim()}>{textEdit.confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
