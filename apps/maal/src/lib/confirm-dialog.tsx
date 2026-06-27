import { useState, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldLabel } from '@/components/ui/field'

const STORAGE_KEY = 'maal:skip-last-tab-confirm'

export function shouldSkipLastTabConfirm(): boolean {
  return localStorage.getItem(STORAGE_KEY) === 'true'
}

export function setSkipLastTabConfirm(skip: boolean) {
  if (skip) {
    localStorage.setItem(STORAGE_KEY, 'true')
  } else {
    localStorage.removeItem(STORAGE_KEY)
  }
}

interface ConfirmDialogProps {
  title: string
  message: string
  onConfirm: () => void
  onCancel: () => void
}

function ConfirmDialog({ title, message, onConfirm, onCancel }: ConfirmDialogProps) {
  const [dontShow, setDontShow] = useState(false)

  const handleConfirm = useCallback(() => {
    setSkipLastTabConfirm(dontShow)
    onConfirm()
  }, [dontShow, onConfirm])

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCancel() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-sm">
        <DialogTitle>{title}</DialogTitle>
        <div className='space-y-2 pb-2'>
          <p className="text-xs text-muted-foreground">{message}</p>
        </div>
        <DialogFooter>
          <Field orientation="horizontal">
            <Checkbox
              id="dont-show-checkbox"
              checked={dontShow}
              onCheckedChange={(checked) => setDontShow(checked === true)}
            />
            <FieldLabel htmlFor="dont-show-checkbox" className='font-normal'>Don't show this again</FieldLabel>
          </Field>
          <Button variant="outline" onClick={onCancel}>Cancel</Button>
          <Button onClick={handleConfirm}>Delete</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function confirmDialog(title: string, message: string): Promise<boolean> {
  return new Promise((resolve) => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const cleanup = () => {
      root.unmount()
      container.remove()
    }

    root.render(
      <ConfirmDialog
        title={title}
        message={message}
        onConfirm={() => { cleanup(); resolve(true) }}
        onCancel={() => { cleanup(); resolve(false) }}
      />
    )
  })
}
