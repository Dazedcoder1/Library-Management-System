import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ArrowRight } from 'lucide-react'
import { loansApi } from '../api/endpoints'
import { errorMessage } from '../api/client'
import type { Loan } from '../api/types'
import { useToast } from '../hooks/toast'
import { formatDate } from '../lib/format'
import { Modal } from './Modal'
import { Button, Skeleton } from './ui'

/**
 * Shows what renewing a loan would do before anything changes: the new due date, renewals used,
 * and every reason it can't be renewed. Renewing happens only on the confirm button.
 */
export function RenewDialog({ loan, onClose, onRenewed }: { loan: Loan | null; onClose: () => void; onRenewed?: (l: Loan) => void }) {
  const toast = useToast()
  const qc = useQueryClient()
  const preview = useQuery({
    queryKey: ['loan', loan?.id, 'renewal'],
    queryFn: () => loansApi.previewRenewal(loan!.id),
    enabled: loan !== null,
    staleTime: 0,
  })
  const renew = useMutation({
    mutationFn: (id: number) => loansApi.renew(id),
    onSuccess: (l) => {
      toast.success(`Renewed “${l.bookTitle}”. Now due ${formatDate(l.dueAt)}.`)
      for (const key of [['loans'], ['loan'], ['me'], ['dashboard'], ['book'], ['books'], ['users'], ['holds']]) {
        void qc.invalidateQueries({ queryKey: key })
      }
      onRenewed?.(l)
      onClose()
    },
    onError: (e) => toast.error(e),
  })
  const p = preview.data

  return (
    <Modal
      open={loan !== null}
      onClose={onClose}
      title="Renew loan"
      description={loan ? `“${loan.bookTitle}” · ${loan.barcode}` : undefined}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {p?.eligible && p.newDueAt && (
            <Button loading={renew.isPending} onClick={() => renew.mutate(p.loan.id)}>
              Renew to {formatDate(p.newDueAt)}
            </Button>
          )}
        </>
      }
    >
      {preview.isLoading && <Skeleton className="h-28" />}
      {preview.isError && <p className="text-sm text-rose-600 dark:text-rose-400">{errorMessage(preview.error)}</p>}
      {p && (
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-2" aria-label="Due date">
            <span>
              <span className="block text-[11px] uppercase tracking-wide text-slate-500">Due now</span>
              <span className="font-medium">{formatDate(p.loan.dueAt)}</span>
            </span>
            {p.newDueAt && p.eligible && (
              <>
                <ArrowRight className="size-4 text-slate-400" aria-hidden />
                <span>
                  <span className="block text-[11px] uppercase tracking-wide text-slate-500">After renewing</span>
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">{formatDate(p.newDueAt)}</span>
                </span>
              </>
            )}
          </div>
          <dl className="grid grid-cols-2 gap-3">
            <div>
              <dt className="text-[11px] uppercase tracking-wide text-slate-500">Renewals used</dt>
              <dd>
                {p.loan.renewals} of {p.loan.maxRenewals}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wide text-slate-500">Adds</dt>
              <dd>{p.renewalDays} days</dd>
            </div>
          </dl>
          {p.problems.length > 0 && (
            <div
              role="alert"
              className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <p className="flex items-center gap-1.5 font-medium">
                <AlertTriangle className="size-4" aria-hidden /> This loan can't be renewed
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {p.problems.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
