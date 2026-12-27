import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleCheck, CircleSlash } from 'lucide-react'
import { usersApi } from '../api/endpoints'
import type { User } from '../api/types'
import { errorMessage } from '../api/client'
import { useToast } from '../hooks/toast'
import { useMoney } from '../hooks/settings'
import { formatDateTime } from '../lib/format'
import { Modal } from './Modal'
import { Button, EmptyState, Field, Skeleton, Textarea } from './ui'

/** Whether the member can borrow right now, worked out by the server with the desk's own rules. */
export function EligibilityPanel({ memberId }: { memberId: number }) {
  const money = useMoney()
  const e = useQuery({ queryKey: ['users', memberId, 'eligibility'], queryFn: () => usersApi.eligibility(memberId) })
  if (e.isLoading) return <Skeleton className="mt-4 h-16" />
  if (e.isError || !e.data) return <p className="mt-4 text-sm text-rose-600">Couldn't check whether this member can borrow: {errorMessage(e.error)}</p>
  const d = e.data
  return (
    <section
      aria-label="Borrowing"
      className={
        d.canBorrow
          ? 'mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 dark:border-emerald-500/20 dark:bg-emerald-500/5'
          : 'mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-500/30 dark:bg-amber-500/10'
      }
    >
      <p className="flex items-center gap-2 font-medium text-slate-900 dark:text-white">
        {d.canBorrow ? <CircleCheck className="size-4 text-emerald-600" /> : <CircleSlash className="size-4 text-amber-600" />}
        {d.canBorrow ? 'Can borrow' : "Can't borrow right now"}
      </p>
      {!d.canBorrow && (
        <ul className="mt-1.5 list-disc space-y-0.5 pl-6 text-sm text-slate-700 dark:text-slate-200">
          {d.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
        {d.loansLeft} of {d.maxActiveLoans} loans left. Books are lent for {d.loanDays} days and can be renewed {d.maxRenewals}{' '}
        {d.maxRenewals === 1 ? 'time' : 'times'}.{d.fineBlockThreshold !== null && ` Unpaid fines of ${money(d.fineBlockThreshold)} or more stop borrowing.`}
        {d.overdueLoans > 0 && ` ${d.overdueLoans} ${d.overdueLoans === 1 ? 'book is' : 'books are'} overdue.`}
      </p>
    </section>
  )
}

/** Suspends or reactivates the account, with an optional reason kept in the account's activity. */
export function StatusModal({ member, onClose }: { member: User; onClose: () => void }) {
  const toast = useToast()
  const qc = useQueryClient()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const suspending = member.status === 'ACTIVE'

  const submit = async () => {
    setBusy(true)
    try {
      const updated = suspending ? await usersApi.suspend(member.id, reason.trim()) : await usersApi.reactivate(member.id, reason.trim())
      qc.setQueryData(['users', member.id], updated)
      void qc.invalidateQueries({ queryKey: ['users'] })
      toast.success(suspending ? `${member.fullName}'s account is suspended` : `${member.fullName}'s account is active again`)
      onClose()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={suspending ? `Suspend ${member.fullName}?` : `Reactivate ${member.fullName}?`}
      description={
        suspending
          ? "They won't be able to borrow, renew or place holds until the account is reactivated. Books they have stay on loan."
          : 'They can borrow, renew and place holds again, within the usual limits.'
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={suspending ? 'danger' : 'primary'} loading={busy} onClick={submit}>
            {suspending ? 'Suspend account' : 'Reactivate account'}
          </Button>
        </>
      }
    >
      <Field label="Reason" hint="Optional. It's kept in the account's activity for other staff to see.">
        {(id) => <Textarea id={id} rows={3} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
    </Modal>
  )
}

/** The audit trail entries about this account and by this member, newest first. */
export function MemberActivity({ memberId }: { memberId: number }) {
  const a = useQuery({ queryKey: ['users', memberId, 'activity'], queryFn: () => usersApi.activity(memberId) })
  if (a.isLoading) return <Skeleton className="m-5 h-24" />
  if (a.isError) return <EmptyState title="Couldn't load the activity" description={errorMessage(a.error)} />
  if (!a.data?.length) return <EmptyState title="No activity yet" description="Changes to this account and the member's own actions show up here." />
  return (
    <ol className="divide-y divide-slate-100 dark:divide-slate-800">
      {a.data.map((x) => (
        <li key={x.id} className="flex flex-col gap-0.5 px-5 py-3 sm:flex-row sm:items-baseline sm:gap-4">
          <time dateTime={x.createdAt} className="shrink-0 text-xs text-slate-500 sm:w-40">
            {formatDateTime(x.createdAt)}
          </time>
          <p className="text-sm text-slate-700 dark:text-slate-200">
            <span className="font-medium text-slate-900 dark:text-white">{x.actorName}</span> {x.details}
          </p>
        </li>
      ))}
    </ol>
  )
}
