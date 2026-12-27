import { Link } from 'react-router-dom'
import type { FinePayment } from '../api/types'
import { useMoney } from '../hooks/settings'
import { formatDateTime } from '../lib/format'
import { METHOD_LABEL, PaymentReceiptButton, REASON_LABEL, fineRef, receiptNo } from './PaymentReceipt'
import { EmptyState, Table, Td, Th } from './ui'

/** Payments taken, newest first, each with its receipt. */
export function PaymentsTable({ payments, showMember = true, empty }: { payments: FinePayment[]; showMember?: boolean; empty: string }) {
  const money = useMoney()
  if (payments.length === 0) return <EmptyState title={empty} />
  return (
    <Table>
      <thead>
        <tr>
          <Th>Receipt</Th>
          {showMember && <Th>Member</Th>}
          <Th className="hidden md:table-cell">For</Th>
          <Th className="text-right">Amount</Th>
          <Th className="hidden sm:table-cell">Paid by</Th>
          <Th className="hidden lg:table-cell">Taken by</Th>
          <Th className="text-right">
            <span className="sr-only">Actions</span>
          </Th>
        </tr>
      </thead>
      <tbody>
        {payments.map((p) => (
          <tr key={p.id}>
            <Td>
              <span className="block font-mono text-xs font-semibold">{receiptNo(p.id)}</span>
              <span className="block text-xs text-slate-500">{formatDateTime(p.paidAt)}</span>
            </Td>
            {showMember && (
              <Td>
                <Link to={`/members/${p.memberId}`} className="font-medium hover:text-indigo-600">
                  {p.memberName}
                </Link>
                <span className="block font-mono text-xs text-slate-500">{p.memberCard}</span>
              </Td>
            )}
            <Td className="hidden md:table-cell">
              <span className="block">{REASON_LABEL[p.fineReason]}</span>
              <span className="block max-w-56 truncate text-xs text-slate-500">
                {fineRef(p.fineId)}
                {p.bookTitle ? ` · ${p.bookTitle}` : ''}
              </span>
            </Td>
            <Td className="whitespace-nowrap text-right tabular-nums">
              <span className="font-semibold">{money(p.amount)}</span>
              <span className="block text-xs text-slate-500">{p.balanceAfter > 0 ? `${money(p.balanceAfter)} left` : 'Paid in full'}</span>
            </Td>
            <Td className="hidden sm:table-cell">{METHOD_LABEL[p.method]}</Td>
            <Td className="hidden lg:table-cell">{p.receivedByName ?? 'Library staff'}</Td>
            <Td className="text-right">
              <PaymentReceiptButton payment={p} />
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  )
}
