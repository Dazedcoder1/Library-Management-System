import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Printer, ReceiptText } from 'lucide-react'
import type { FinePayment, FineReason, PaymentMethod } from '../api/types'
import { useMoney, useSettings } from '../hooks/settings'
import { formatDateTime } from '../lib/format'
import { Modal } from './Modal'
import { LibraryMark, ReferenceBarcode, usePrintReceipt } from './Receipt'
import { Button } from './ui'

/** The number printed on a payment receipt, e.g. RCPT-000123. */
export function receiptNo(paymentId: number) {
  return `RCPT-${String(paymentId).padStart(6, '0')}`
}

/** The reference of the charge a payment was for, e.g. FN-000045. */
export function fineRef(fineId: number) {
  return `FN-${String(fineId).padStart(6, '0')}`
}

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  CARD: 'Card',
  TRANSFER: 'Bank or UPI transfer',
  OTHER: 'Other',
}

export const REASON_LABEL: Record<FineReason, string> = {
  OVERDUE: 'Late fee',
  LOST: 'Lost item',
  DAMAGE: 'Damage',
  OTHER: 'Other charge',
}

/** The rows of a payment receipt, in print order. The member appears only by library card. */
export function paymentReceiptRows(p: FinePayment, money: (n: number) => string): [string, string][] {
  const rows: [string, string][] = [
    ['Receipt no.', receiptNo(p.id)],
    ['Library card', p.memberCard],
    ['For charge', `${fineRef(p.fineId)} · ${REASON_LABEL[p.fineReason] ?? p.fineReason}`],
  ]
  if (p.bookTitle) rows.push(['Book', p.bookTitle])
  rows.push(['Charge total', money(p.fineAmount)], ['Amount paid', money(p.amount)], ['Paid by', METHOD_LABEL[p.method] ?? p.method])
  if (p.reference) rows.push(['Payment reference', p.reference])
  rows.push(['Paid on', formatDateTime(p.paidAt)], ['Still owed', money(p.balanceAfter)], ['Received by', p.receivedByName ?? 'Library staff'])
  return rows
}

/** A receipt for one payment, made from the payment the server recorded, never from what was typed. */
export function PaymentReceiptBody({ payment, printedAt }: { payment: FinePayment; printedAt?: string }) {
  const settings = useSettings()
  const money = useMoney()
  const no = receiptNo(payment.id)
  return (
    <div className="receipt mx-auto w-full max-w-xs bg-white font-mono text-xs text-black" data-testid="payment-receipt">
      <LibraryMark />
      <p className="mt-1.5 text-center text-sm font-bold uppercase tracking-wide">{settings.libraryName}</p>
      <p className="mt-0.5 text-center font-semibold">Payment receipt</p>
      <dl className="mt-3 border-y border-dashed border-black/50 py-2">
        {paymentReceiptRows(payment, money).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 py-0.5">
            <dt className="shrink-0">{k}</dt>
            <dd className="min-w-0 break-words text-right font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-center text-[11px]">
        {payment.balanceAfter > 0 ? 'The rest is still on your library account.' : 'This charge is paid in full. Thank you.'}
      </p>
      <ReferenceBarcode value={no} />
      <p className="text-center text-[10px] tracking-widest">{no}</p>
      <p className="mt-2 text-center text-[10px]">Printed {formatDateTime(printedAt ?? new Date().toISOString())}</p>
    </div>
  )
}

/** The receipt with a print button, to show inside a dialog. */
export function PaymentReceiptPanel({ payment }: { payment: FinePayment }) {
  const [printedAt] = useState(() => new Date().toISOString())
  const { printing, print } = usePrintReceipt()
  const body = <PaymentReceiptBody payment={payment} printedAt={printedAt} />
  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-slate-200 bg-white px-3 py-4 shadow-inner dark:border-slate-700">{body}</div>
      <Button className="w-full" onClick={print} loading={printing}>
        <Printer className="size-4" /> Print receipt
      </Button>
      {printing &&
        createPortal(
          <div id="receipt-print" aria-hidden>
            {body}
          </div>,
          document.body,
        )}
    </div>
  )
}

/** Opens a payment's receipt to check and print it again. */
export function PaymentReceiptButton({ payment, size = 'sm' }: { payment: FinePayment; size?: 'sm' | 'md' }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button type="button" size={size} variant="ghost" onClick={() => setOpen(true)} aria-label={`Receipt ${receiptNo(payment.id)}`}>
        <ReceiptText className="size-3.5" /> Receipt
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Payment receipt"
        description="It shows the library card number, not the member's name or contact details."
        size="sm"
      >
        {open && <PaymentReceiptPanel payment={payment} />}
      </Modal>
    </>
  )
}
