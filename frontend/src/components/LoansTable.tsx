import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { RefreshCcw, Undo2 } from 'lucide-react'
import { loansApi } from '../api/endpoints'
import type { Loan, ReturnResult } from '../api/types'
import { useToast } from '../hooks/toast'
import { useMoney } from '../hooks/settings'
import { daysUntil, formatDate, formatRelative } from '../lib/format'
import { BookCover } from './BookCover'
import { txRef } from './Receipt'
import { ConfirmButton } from './ConfirmButton'
import { RenewDialog } from './RenewDialog'
import { LoanStatusBadge } from './StatusBadge'
import { Button, EmptyState, Table, Td, Th } from './ui'

interface LoansTableProps {
  loans: Loan[]
  /** Show member column (staff views). */
  showMember?: boolean
  /** Staff can return and mark lost. */
  staffActions?: boolean
  /** Borrowers can renew their own loans. */
  allowRenew?: boolean
  emptyTitle?: string
  onReturned?: (result: ReturnResult) => void
  /** Opens the full transaction (staff views); shows each loan's reference and librarian. */
  onOpen?: (loan: Loan) => void
}

export function LoansTable({ loans, showMember, staffActions, allowRenew = true, emptyTitle = 'No loans', onReturned, onOpen }: LoansTableProps) {
  const toast = useToast()
  const money = useMoney()
  const qc = useQueryClient()
  const refresh = () => {
    for (const key of [['loans'], ['me'], ['dashboard'], ['book'], ['books'], ['users'], ['holds'], ['fines']]) {
      void qc.invalidateQueries({ queryKey: key })
    }
  }

  const [renewing, setRenewing] = useState<Loan | null>(null)
  const ret = useMutation({
    mutationFn: (id: number) => loansApi.returnLoan(id),
    onSuccess: (r) => {
      let msg = `Returned “${r.loan.bookTitle}”.`
      if (r.fine) msg += ` Fine of ${money(r.fine.amount)} added.`
      if (r.holdReadyFor) msg += ` Put it on the hold shelf for ${r.holdReadyFor.memberName}.`
      toast.success(msg)
      onReturned?.(r)
      refresh()
    },
    onError: (e) => toast.error(e),
  })

  if (loans.length === 0) return <EmptyState title={emptyTitle} />

  return (
    <>
      <RenewDialog loan={renewing} onClose={() => setRenewing(null)} />
      <Table>
        <thead>
          <tr>
            <Th>Book</Th>
            {showMember && <Th className="hidden md:table-cell">Member</Th>}
            <Th className="hidden sm:table-cell">Checked out</Th>
            {onOpen && <Th className="hidden xl:table-cell">Librarian</Th>}
            <Th>Due</Th>
            <Th>Status</Th>
            <Th className="text-right">
              <span className="sr-only">Actions</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {loans.map((l) => {
            const dueIn = daysUntil(l.dueAt)
            return (
              <tr key={l.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                <Td>
                  <Link to={`/books/${l.bookId}`} className="flex min-w-48 items-center gap-3">
                    <span className="w-8 shrink-0">
                      <BookCover title={l.bookTitle} coverUrl={l.coverUrl} size="sm" />
                    </span>
                    <span className="min-w-0">
                      <span className="block max-w-64 truncate font-medium text-slate-900 hover:text-indigo-600 dark:text-slate-100">{l.bookTitle}</span>
                      <span className="block truncate font-mono text-[11px] text-slate-400">{l.barcode}</span>
                    </span>
                  </Link>
                  {onOpen && (
                    <button
                      type="button"
                      onClick={() => onOpen(l)}
                      className="mt-1 font-mono text-[11px] text-indigo-600 underline-offset-2 hover:underline dark:text-indigo-400"
                      aria-label={`Open transaction ${txRef(l.id)}`}
                    >
                      {txRef(l.id)}
                    </button>
                  )}
                </Td>
                {showMember && (
                  <Td className="hidden md:table-cell">
                    <Link to={`/members/${l.memberId}`} className="hover:text-indigo-600">
                      <span className="block font-medium">{l.memberName}</span>
                      <span className="block font-mono text-[11px] text-slate-400">{l.memberCard}</span>
                    </Link>
                  </Td>
                )}
                <Td className="hidden whitespace-nowrap sm:table-cell">{formatDate(l.checkedOutAt)}</Td>
                {onOpen && (
                  <Td className="hidden text-xs xl:table-cell">
                    <span className="block">{l.issuedByName ?? '—'}</span>
                    {l.returnedByName && <span className="block text-slate-400">In: {l.returnedByName}</span>}
                  </Td>
                )}
                <Td className="whitespace-nowrap">
                  {l.status === 'RETURNED' ? (
                    <span className="text-slate-500">Returned {formatDate(l.returnedAt)}</span>
                  ) : (
                    <>
                      <span
                        className={
                          l.overdue ? 'font-medium text-rose-600 dark:text-rose-400' : dueIn <= 2 ? 'font-medium text-amber-600 dark:text-amber-400' : ''
                        }
                      >
                        {formatDate(l.dueAt)}
                      </span>
                      <span className="block text-[11px] text-slate-400">{formatRelative(l.dueAt)}</span>
                    </>
                  )}
                </Td>
                <Td>
                  <div className="flex flex-col items-start gap-1">
                    <LoanStatusBadge loan={l} />
                    {l.accruedFine > 0 && <span className="text-[11px] text-rose-600 dark:text-rose-400">{money(l.accruedFine)} fine</span>}
                    {l.status === 'ACTIVE' && l.maxRenewals > 0 && (
                      <span className="text-[11px] text-slate-400">
                        Renewed {l.renewals}/{l.maxRenewals}
                      </span>
                    )}
                    {allowRenew && l.status === 'ACTIVE' && l.renewBlockedReason && (
                      <span className="max-w-56 text-[11px] text-amber-700 dark:text-amber-400">{l.renewBlockedReason}</span>
                    )}
                  </div>
                </Td>
                <Td className="text-right">
                  {l.status === 'ACTIVE' && (
                    <div className="flex items-center justify-end gap-1.5">
                      {allowRenew && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!l.canRenew}
                          title={l.canRenew ? 'Renew' : (l.renewBlockedReason ?? 'This loan cannot be renewed')}
                          onClick={() => setRenewing(l)}
                        >
                          <RefreshCcw className="size-3.5" /> Renew
                        </Button>
                      )}
                      {staffActions && (
                        <>
                          <Button size="sm" loading={ret.isPending && ret.variables === l.id} onClick={() => ret.mutate(l.id)}>
                            <Undo2 className="size-3.5" /> Return
                          </Button>
                          <ConfirmButton
                            size="sm"
                            variant="ghost"
                            title="Mark as lost?"
                            message={`“${l.bookTitle}” (${l.barcode}) will be marked lost and ${l.memberName} will be charged the lost item fee.`}
                            confirmLabel="Mark lost"
                            onConfirm={async () => {
                              try {
                                await loansApi.markLost(l.id)
                                toast.success('Marked as lost and fee charged')
                                refresh()
                              } catch (e) {
                                toast.error(e)
                              }
                            }}
                          >
                            Lost
                          </ConfirmButton>
                        </>
                      )}
                    </div>
                  )}
                </Td>
              </tr>
            )
          })}
        </tbody>
      </Table>
    </>
  )
}
