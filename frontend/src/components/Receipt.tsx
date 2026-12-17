import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Printer } from 'lucide-react'
import type { Fine, Loan } from '../api/types'
import { useMoney, useSettings } from '../hooks/settings'
import { formatDate, formatDateTime } from '../lib/format'
import { Button } from './ui'

/** The reference printed on receipts and accepted by the loan search, e.g. TX-000123. */
export function txRef(id: number) {
  return `TX-${String(id).padStart(6, '0')}`
}

export type ReceiptKind = 'ISSUE' | 'RETURN'

const CONDITION: Record<string, string> = { GOOD: 'Good', DAMAGED: 'Damaged', LOST: 'Lost' }
const REASON: Record<string, string> = { OVERDUE: 'Late fee', DAMAGE: 'Damage charge', LOST: 'Replacement fee', OTHER: 'Charge' }

interface ReceiptProps {
  loan: Loan
  kind: ReceiptKind
  /** Charges made when it came back. */
  charges?: Fine[]
}

/**
 * A loan or return receipt. It names the member only by library card, so a lost receipt gives away as little as
 * possible.
 */
export function ReceiptBody({ loan, kind, charges = [] }: ReceiptProps) {
  const settings = useSettings()
  const money = useMoney()
  const librarian = (kind === 'ISSUE' ? loan.issuedByName : loan.returnedByName) ?? 'Library staff'
  const rows: [string, string][] = [
    ['Reference', txRef(loan.id)],
    ['Library card', loan.memberCard],
    ['Book', loan.bookTitle],
    ['Author', loan.bookAuthors],
    ['Copy barcode', loan.barcode],
    ['Issued', formatDate(loan.checkedOutAt)],
    ['Due back', formatDate(loan.dueAt)],
  ]
  if (loan.renewals > 0) rows.push(['Renewals', `${loan.renewals} of ${loan.maxRenewals}`])
  if (kind === 'RETURN') {
    rows.push(['Returned', formatDate(loan.returnedAt)])
    if (loan.returnCondition) rows.push(['Condition', CONDITION[loan.returnCondition] ?? loan.returnCondition])
    for (const f of charges) rows.push([REASON[f.reason] ?? 'Charge', money(f.amount)])
  }
  rows.push([kind === 'ISSUE' ? 'Issued by' : 'Checked in by', librarian])

  return (
    <div className="receipt mx-auto w-full max-w-xs font-mono text-xs text-slate-900">
      <p className="text-center text-sm font-bold uppercase tracking-wide">{settings.libraryName}</p>
      <p className="mt-0.5 text-center">{kind === 'ISSUE' ? 'Loan receipt' : 'Return receipt'}</p>
      <p className="mt-0.5 text-center text-[10px]">{formatDateTime(new Date().toISOString())}</p>
      <dl className="mt-3 border-y border-dashed border-slate-400 py-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 py-0.5">
            <dt className="shrink-0">{k}</dt>
            <dd className="min-w-0 break-words text-right font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-center text-[10px]">
        {kind === 'ISSUE' ? 'Please return or renew by the due date.' : 'Thank you. Any charges are on your account.'}
      </p>
    </div>
  )
}

/** Prints just the receipt: the rest of the page is hidden while the print dialog is open. */
export function PrintReceiptButton({ loan, kind, charges, size = 'sm', variant = 'outline' }: ReceiptProps & {
  size?: 'sm' | 'md'
  variant?: 'outline' | 'secondary' | 'ghost'
}) {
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

  return (
    <>
      <Button type="button" size={size} variant={variant} onClick={() => setPrinting(true)}>
        <Printer className="size-3.5" /> Print receipt
      </Button>
      {printing &&
        createPortal(
          <div id="receipt-print" aria-hidden>
            <ReceiptBody loan={loan} kind={kind} charges={charges} />
          </div>,
          document.body,
        )}
    </>
  )
}
