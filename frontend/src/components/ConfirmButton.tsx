import { useState, type ReactNode } from 'react'
import { Modal } from './Modal'
import { Button, type ButtonProps } from './ui'

interface ConfirmButtonProps extends Omit<ButtonProps, 'onClick'> {
  title: string
  message: ReactNode
  confirmLabel?: string
  onConfirm: () => Promise<unknown> | void
}

/** A button that asks before running a destructive action. */
export function ConfirmButton({ title, message, confirmLabel = 'Confirm', onConfirm, children, ...rest }: ConfirmButtonProps) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <>
      <Button {...rest} onClick={() => setOpen(true)}>
        {children}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await onConfirm()
                  setOpen(false)
                } finally {
                  setBusy(false)
                }
              }}
            >
              {confirmLabel}
            </Button>
          </>
        }
      >
        <div className="text-sm text-slate-600 dark:text-slate-300">{message}</div>
      </Modal>
    </>
  )
}
