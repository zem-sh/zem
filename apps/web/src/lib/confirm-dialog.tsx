import { useState, useCallback } from 'react'
import { useDialogStore } from '@/store/dialog-store'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
  Button,
  Checkbox,
  Field,
  FieldLabel,
} from '@zem-sh/ui'

const STORAGE_KEY = 'zem:skip-last-tab-confirm'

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

export function ConfirmDialog() {
  const { confirm, closeConfirm } = useDialogStore()
  const [dontShow, setDontShow] = useState(false)

  const handleConfirm = useCallback(() => {
    setSkipLastTabConfirm(dontShow)
    closeConfirm(true)
  }, [dontShow, closeConfirm])

  const handleCancel = useCallback(() => {
    closeConfirm(false)
  }, [closeConfirm])

  return (
    <Dialog open={confirm.open} onOpenChange={(o) => { if (!o) handleCancel() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-sm">
        <DialogTitle>{confirm.title}</DialogTitle>
        <div className='mb-2 px-2 text-muted-foreground'>
          <p>{confirm.message}</p>
        </div>
        <Field orientation="horizontal" className="px-2">
          <Checkbox
            id="dont-show-checkbox"
            checked={dontShow}
            onCheckedChange={(checked) => setDontShow(checked === true)}
          />
          <FieldLabel htmlFor="dont-show-checkbox" className='px-0 font-normal'>Don't show this again</FieldLabel>
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={handleCancel}>Cancel</Button>
          <Button className="w-32" onClick={handleConfirm}>Delete</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
