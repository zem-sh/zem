import { useState, useCallback, useEffect } from 'react'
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

/** localStorage key backing the "don't show this again" opt-out of the last-tab confirm. */
export const LAST_TAB_CONFIRM_KEY = 'zem:skip-last-tab-confirm'

export function ConfirmDialog() {
  const { confirm, closeConfirm } = useDialogStore()
  const [dontShow, setDontShow] = useState(false)

  // Every confirmation starts unchecked; the opt-out is remembered per key.
  useEffect(() => {
    if (confirm.open) setDontShow(false)
  }, [confirm.open])

  const handleConfirm = useCallback(() => {
    if (confirm.dontShowAgainKey && dontShow) {
      localStorage.setItem(confirm.dontShowAgainKey, 'true')
    }
    closeConfirm(true)
  }, [confirm.dontShowAgainKey, dontShow, closeConfirm])

  const handleCancel = useCallback(() => {
    closeConfirm(false)
  }, [closeConfirm])

  return (
    <Dialog open={confirm.open} onOpenChange={(o) => { if (!o) handleCancel() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-sm">
        {confirm.title && <DialogTitle>{confirm.title}</DialogTitle>}
        <div className='mb-2 px-2 text-muted-foreground'>
          <p>{confirm.message}</p>
        </div>
        {confirm.dontShowAgainKey && (
          <Field orientation="horizontal" className="px-2">
            <Checkbox
              id="dont-show-checkbox"
              checked={dontShow}
              onCheckedChange={(checked) => setDontShow(checked === true)}
            />
            <FieldLabel htmlFor="dont-show-checkbox" className='px-0 font-normal'>
              {confirm.dontShowAgainLabel}
            </FieldLabel>
          </Field>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={handleCancel}>{confirm.cancelLabel}</Button>
          <Button
            className="w-32"
            variant={confirm.danger ? 'destructive' : 'default'}
            onClick={handleConfirm}
          >
            {confirm.confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
