import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Printer, ReceiptText } from 'lucide-react'
import type { Fine, Loan, LoanRenewal } from '../api/types'
import { useMoney, useSettings } from '../hooks/settings'
import { code128Path } from '../lib/code128'
import { formatDate, formatDateTime } from '../lib/format'
import { Modal } from './Modal'
import { Button } from './ui'

/** The reference printed on receipts and accepted by the loan search, e.g. TX-000123. */
export function txRef(id: number) {
  return `TX-${String(id).padStart(6, '0')}`
}

export type ReceiptKind = 'ISSUE' | 'RENEWAL' | 'RETURN'

const CONDITION: Record<string, string> = {
  GOOD: 'Good',
  DAMAGED: 'Damaged',
  LOST: 'Lost',
}
const REASON: Record<string, string> = {
  OVERDUE: 'Late fee',
  DAMAGE: 'Damage charge',
  LOST: 'Replacement fee',
  OTHER: 'Charge',
}
const FINE_STATUS: Record<string, string> = { PAID: 'paid', WAIVED: 'waived' }

interface ReceiptProps {
  loan: Loan
  kind: ReceiptKind
  /** Charges on this loan, shown on a return receipt with whether each is paid, waived or still owed. */
  charges?: Fine[]
  /** The loan's renewals, oldest first. A renewal receipt shows the latest one. */
  renewals?: LoanRenewal[]
}

/** Which receipt a loan gets when it is reprinted: a return once it has ended, a renewal once it has been renewed. */
export function receiptKindFor(loan: Loan, renewals: LoanRenewal[] = []): ReceiptKind {
  if (loan.status !== 'ACTIVE') return 'RETURN'
  return renewals.length > 0 ? 'RENEWAL' : 'ISSUE'
}

export function receiptTitle(loan: Loan, kind: ReceiptKind) {
  if (kind === 'RETURN') return loan.status === 'LOST' ? 'Lost item receipt' : 'Return receipt'
  return kind === 'RENEWAL' ? 'Renewal receipt' : 'Loan receipt'
}

/** The rows of a receipt, in print order. Kept apart from the layout so the privacy rules can be tested. */
export function receiptRows(loan: Loan, kind: ReceiptKind, charges: Fine[], renewals: LoanRenewal[], money: (n: number) => string) {
  const rows: [string, string][] = [
    ['Reference', txRef(loan.id)],
    ['Library card', loan.memberCard],
    ['Book', loan.bookTitle],
  ]
  if (loan.bookAuthors) rows.push(['Author', loan.bookAuthors])
  rows.push(['Copy barcode', loan.barcode], ['Issued', formatDate(loan.checkedOutAt)], ['Issued by', loan.issuedByName ?? 'Library staff'])

  const last = renewals.at(-1)
  if (kind === 'RENEWAL' && last) {
    rows.push(
      ['Renewed', formatDate(last.renewedAt)],
      ['Renewed by', last.byMember ? 'Member, online' : (last.renewedByName ?? 'Library staff')],
      ['Was due', formatDate(last.oldDueAt)],
    )
  }
  rows.push(['Due back', formatDate(loan.dueAt)])
  if (loan.renewals > 0) rows.push(['Renewals', `${loan.renewals} of ${loan.maxRenewals}`])

  if (kind === 'RETURN') {
    const lost = loan.status === 'LOST'
    rows.push([lost ? 'Marked lost' : 'Returned', formatDate(loan.returnedAt)])
    if (!lost && loan.returnCondition) rows.push(['Condition', CONDITION[loan.returnCondition] ?? loan.returnCondition])
    rows.push([lost ? 'Recorded by' : 'Checked in by', loan.returnedByName ?? 'Library staff'])
    for (const f of charges) {
      const status = FINE_STATUS[f.status]
      rows.push([REASON[f.reason] ?? 'Charge', status ? `${money(f.amount)} (${status})` : money(f.amount)])
    }
  }
  return rows
}

function receiptNote(kind: ReceiptKind, charges: Fine[]) {
  if (kind !== 'RETURN') return 'Please return or renew by the due date.'
  return charges.some((f) => f.status === 'UNPAID') ? 'Unpaid charges are on your library account.' : 'Thank you for returning it.'
}

/** The library's shelf mark, drawn in black so it prints on any printer. */
export function LibraryMark() {
  return (
    <svg viewBox="0 0 32 32" className="mx-auto size-7" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#171614" />
      <path d="M9 8h4v16H9zM14.5 8h4v16h-4zM20 9.2l3.8-1 3.9 15.5-3.8 1z" fill="#fff" />
    </svg>
  )
}

export function ReferenceBarcode({ value }: { value: string }) {
  let bars: { d: string; width: number }
  try {
    bars = code128Path(value)
  } catch {
    return null
  }
  return (
    <svg
      viewBox={`0 0 ${bars.width} 40`}
      className="mx-auto mt-2 h-10 w-full max-w-[15rem]"
      role="img"
      aria-label={`Barcode for ${value}`}
      preserveAspectRatio="none"
    >
      <path d={bars.d} fill="#000" />
    </svg>
  )
}

/**
 * A loan, renewal or return receipt. It names the member only by library card, never by name, email or phone, so a
 * lost receipt gives away as little as possible. The reference prints as a barcode the desk can scan into the
 * transaction search.
 */
export function ReceiptBody({ loan, kind, charges = [], renewals = [], printedAt }: ReceiptProps & { printedAt?: string }) {
  const settings = useSettings()
  const money = useMoney()
  const rows = receiptRows(loan, kind, charges, renewals, money)
  const ref = txRef(loan.id)

  return (
    <div className="receipt mx-auto w-full max-w-xs bg-white font-mono text-xs text-black" data-testid="receipt">
      <LibraryMark />
      <p className="mt-1.5 text-center text-sm font-bold uppercase tracking-wide">{settings.libraryName}</p>
      <p className="mt-0.5 text-center font-semibold">{receiptTitle(loan, kind)}</p>
      <dl className="mt-3 border-y border-dashed border-black/50 py-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 py-0.5">
            <dt className="shrink-0">{k}</dt>
            <dd className="min-w-0 break-words text-right font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-center text-[11px]">{receiptNote(kind, charges)}</p>
      <ReferenceBarcode value={ref} />
      <p className="text-center text-[10px] tracking-widest">{ref}</p>
      <p className="mt-2 text-center text-[10px]">Printed {formatDateTime(printedAt ?? new Date().toISOString())}</p>
    </div>
  )
}

/** Sends just the receipt to the printer: the rest of the page is hidden while the print dialog is open. */
export function usePrintReceipt() {
  const [printing, setPrinting] = useState(false)
  useEffect(() => {
    if (!printing) return
    document.body.classList.add('printing-receipt')
    const done = () => {
      document.body.classList.remove('printing-receipt')
      setPrinting(false)
    }
    window.addEventListener('afterprint', done)
    const t = window.setTimeout(() => window.print(), 50)
    return () => {
      window.clearTimeout(t)
      window.removeEventListener('afterprint', done)
      document.body.classList.remove('printing-receipt')
    }
  }, [printing])
  return { printing, print: () => setPrinting(true) }
}

/**
 * Opens the receipt to check it, with a button that prints it. The printed copy is the same receipt, made when the
 * dialog opened, so what was checked is what comes out of the printer.
 */
export function PrintReceiptButton({
  loan,
  kind,
  charges,
  renewals,
  size = 'sm',
  variant = 'outline',
}: ReceiptProps & {
  size?: 'sm' | 'md'
  variant?: 'outline' | 'secondary' | 'ghost'
}) {
  const [open, setOpen] = useState(false)
  const [printedAt, setPrintedAt] = useState('')
  const { printing, print } = usePrintReceipt()
  const body = <ReceiptBody loan={loan} kind={kind} charges={charges} renewals={renewals} printedAt={printedAt} />

  return (
    <>
      <Button
        type="button"
        size={size}
        variant={variant}
        onClick={() => {
          setPrintedAt(new Date().toISOString())
          setOpen(true)
        }}
      >
        <ReceiptText className="size-3.5" /> Receipt
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={receiptTitle(loan, kind)}
        description="Check it, then print. It shows the library card number, not the member's name or contact details."
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Close
            </Button>
            <Button onClick={print} loading={printing}>
              <Printer className="size-4" /> Print
            </Button>
          </>
        }
      >
        <div className="rounded-lg border border-slate-200 bg-white px-3 py-4 shadow-inner dark:border-slate-700">{body}</div>
      </Modal>
      {printing &&
        createPortal(
          <div id="receipt-print" aria-hidden>
            {body}
          </div>,
          document.body,
        )}
    </>
  )
}
