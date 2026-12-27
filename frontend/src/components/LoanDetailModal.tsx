import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { loansApi } from '../api/endpoints'
import { errorMessage } from '../api/client'
import { useMoney } from '../hooks/settings'
import { formatDate, formatDateTime } from '../lib/format'
import { Modal } from './Modal'
import { PrintReceiptButton, receiptKindFor, txRef } from './Receipt'
import { LoanStatusBadge } from './StatusBadge'
import { Button, EmptyState, Skeleton } from './ui'

const CONDITION: Record<string, string> = { GOOD: 'Good', DAMAGED: 'Damaged', LOST: 'Lost' }

/** One transaction in full: who issued and checked it in, every renewal and every charge, with its receipt. */
export function LoanDetailModal({ loanId, onClose }: { loanId: number | null; onClose: () => void }) {
  const money = useMoney()
  const loan = useQuery({
    queryKey: ['loan', loanId],
    queryFn: () => loansApi.get(loanId!),
    enabled: loanId !== null,
  })
  const l = loan.data

  return (
    <Modal
      open={loanId !== null}
      onClose={onClose}
      title={loanId === null ? 'Transaction' : `Transaction ${txRef(loanId)}`}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {l && (
            <PrintReceiptButton loan={l} kind={receiptKindFor(l, l.renewalHistory)} charges={l.fines} renewals={l.renewalHistory} size="md" variant="secondary" />
          )}
        </>
      }
    >
      {loan.isLoading && <Skeleton className="h-48" />}
      {loan.isError && <EmptyState title="Couldn't load this loan" description={errorMessage(loan.error)} />}
      {l && (
        <div className="space-y-5 text-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <Link to={`/books/${l.bookId}`} className="font-semibold text-slate-900 hover:text-indigo-600 dark:text-white">
                {l.bookTitle}
              </Link>
              <p className="text-slate-500">{l.bookAuthors}</p>
              <p className="font-mono text-xs text-slate-400">{l.barcode}</p>
            </div>
            <LoanStatusBadge loan={l} />
          </div>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
            {(
              [
                ['Member', <Link key="m" to={`/members/${l.memberId}`} className="hover:text-indigo-600">{l.memberName}</Link>],
                ['Library card', <span key="c" className="font-mono text-xs">{l.memberCard}</span>],
                ['Issued', formatDateTime(l.checkedOutAt)],
                ['Issued by', l.issuedByName ?? 'Not recorded'],
                ['Due', formatDate(l.dueAt)],
                ['Renewals', `${l.renewals} of ${l.maxRenewals}`],
                ['Returned', l.returnedAt ? formatDateTime(l.returnedAt) : 'Not yet'],
                ['Checked in by', l.returnedByName ?? (l.status === 'ACTIVE' ? '—' : 'Not recorded')],
                ['Condition', l.returnCondition ? CONDITION[l.returnCondition] : '—'],
                ['Late fee so far', l.status === 'ACTIVE' ? money(l.accruedFine) : '—'],
              ] as [string, ReactNode][]
            ).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 border-b border-slate-100 pb-1.5 dark:border-slate-800">
                <dt className="text-slate-500">{k}</dt>
                <dd className="text-right font-medium text-slate-800 dark:text-slate-100">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <Link to={`/circulation?tab=ALL&member=${l.memberId}`} onClick={onClose} className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">
              All transactions for this member
            </Link>
            <Link to={`/circulation?tab=ALL&book=${l.bookId}`} onClick={onClose} className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">
              All transactions for this book
            </Link>
          </p>
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Renewal history</h3>
            {l.renewalHistory.length === 0 ? (
              <p className="mt-1 text-slate-500">Not renewed.</p>
            ) : (
              <ol className="mt-2 space-y-1">
                {l.renewalHistory.map((r, i) => (
                  <li key={i} className="flex flex-wrap justify-between gap-2">
                    <span>
                      {formatDateTime(r.renewedAt)} by {r.renewedByName ?? 'someone no longer listed'}
                      <span className="text-slate-400">{r.byMember ? ' (by the member)' : ' (at the desk)'}</span>
                    </span>
                    <span className="text-slate-500">
                      {formatDate(r.oldDueAt)} → {formatDate(r.newDueAt)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Charges</h3>
            {l.fines.length === 0 ? (
              <p className="mt-1 text-slate-500">None.</p>
            ) : (
              <ul className="mt-2 space-y-1">
                {l.fines.map((f) => (
                  <li key={f.id} className="flex flex-wrap justify-between gap-2">
                    <span>
                      {f.reason.charAt(0) + f.reason.slice(1).toLowerCase()}
                      {f.note ? ` · ${f.note}` : ''}
                    </span>
                    <span className="font-medium">
                      {money(f.amount)} <span className="text-xs text-slate-500">({f.status.toLowerCase()})</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Modal>
  )
}
