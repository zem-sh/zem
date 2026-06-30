import { useState, useCallback } from 'react'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldLabel } from '@/components/ui/field'
import { useDialogStore } from '@/store/dialog-store'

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
        <div className='mb-2 text-muted-foreground -mt-2 '>
          <p>{confirm.message}</p>
        </div>
        <Field orientation="horizontal">
          <Checkbox
            id="dont-show-checkbox"
            checked={dontShow}
            onCheckedChange={(checked) => setDontShow(checked === true)}
          />
          <FieldLabel htmlFor="dont-show-checkbox" className='font-normal'>Don't show this again</FieldLabel>
        </Field>
        <DialogFooter>
          <Button className='flex-1' variant="outline" onClick={handleCancel}>Cancel</Button>
          <Button className='flex-1' onClick={handleConfirm}>Delete</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
