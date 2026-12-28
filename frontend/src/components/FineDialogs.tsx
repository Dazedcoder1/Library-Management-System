import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { finesApi } from '../api/endpoints'
import { ApiError, errorMessage } from '../api/client'
import type { Fine, FinePayment, PaymentMethod } from '../api/types'
import { useToast } from '../hooks/toast'
import { useMoney } from '../hooks/settings'
import { formatDate, formatDateTime } from '../lib/format'
import { Modal } from './Modal'
import { METHOD_LABEL, PaymentReceiptButton, PaymentReceiptPanel, REASON_LABEL, fineRef, receiptNo } from './PaymentReceipt'
import { FineStatusBadge } from './StatusBadge'
import { Button, EmptyState, Field, Input, Select, Skeleton, Textarea } from './ui'

/** Everything that shows a fine, a total or a member's standing, refreshed after money changes hands. */
export function useRefreshFines() {
  const qc = useQueryClient()
  return () => {
    for (const k of [['fines'], ['payments'], ['users'], ['user'], ['dashboard'], ['me']]) void qc.invalidateQueries({ queryKey: k })
  }
}

/** A fresh key for one payment form, so a double submit or a retry is recorded once. */
function newRequestKey() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

/** Reads a typed amount into hundredths, or null when it isn't a plain amount with at most two decimals. */
export function parseAmount(text: string): number | null {
  const t = text.trim()
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(t)) return null
  const [whole, frac = ''] = t.split('.')
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'))
}

/**
 * Takes a payment against one fine. It offers the whole balance, accepts a smaller part payment, and refuses more
 * than is owed before asking the server, which checks again. Once the server has recorded it, the dialog shows the
 * receipt made from that record.
 */
export function PaymentDialog({ fine, onClose }: { fine: Fine | null; onClose: () => void }) {
  const money = useMoney()
  const toast = useToast()
  const refresh = useRefreshFines()
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('CASH')
  const [reference, setReference] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [key, setKey] = useState('')
  const [done, setDone] = useState<FinePayment | null>(null)

  useEffect(() => {
    if (!fine) return
    setAmount(fine.balance.toFixed(2))
    setMethod('CASH')
    setReference('')
    setError(null)
    setDone(null)
    setKey(newRequestKey())
  }, [fine])

  const owedCents = fine ? Math.round(fine.balance * 100) : 0
  const cents = parseAmount(amount)
  // The dialog keeps rendering for a moment after it closes, when there is no fine any more.
  const problem = !fine
    ? null
    : cents === null
      ? 'Enter an amount like 25 or 12.50'
      : cents <= 0
        ? 'Enter an amount above zero'
        : cents > owedCents
          ? `Only ${money(fine.balance)} is owed`
          : null

  const submit = async () => {
    if (!fine || problem || cents === null) {
      setError(problem)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const r = await finesApi.pay(fine.id, { amount: cents / 100, method, reference: reference.trim() || undefined, requestKey: key })
      setDone(r.payment)
      toast.success(
        r.fine.status === 'PAID' ? `Paid in full: ${money(r.payment.amount)}` : `Took ${money(r.payment.amount)}. ${money(r.fine.balance)} is still owed.`,
      )
      refresh()
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors?.amount) setError(e.fieldErrors.amount)
      else toast.error(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={!!fine}
      onClose={onClose}
      title={done ? 'Payment recorded' : 'Take a payment'}
      description={
        fine &&
        (done
          ? `${receiptNo(done.id)} for ${fine.memberName}. Check the receipt, then print it if they want one.`
          : `${REASON_LABEL[fine.reason]} for ${fine.memberName}: ${money(fine.balance)} owed${fine.paidAmount > 0 ? ` of ${money(fine.amount)}` : ''}`)
      }
      size="sm"
      footer={
        done ? (
          <Button variant="outline" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={busy} onClick={submit}>
              Record payment
            </Button>
          </>
        )
      }
    >
      {done ? (
        <PaymentReceiptPanel payment={done} />
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <Field label="Amount received" hint="Less than the full amount leaves the rest owed." error={error ?? undefined}>
            {(id) => (
              <Input
                id={id}
                inputMode="decimal"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value)
                  setError(null)
                }}
                aria-invalid={!!error}
                autoFocus
              />
            )}
          </Field>
          <Field label="Paid by">
            {(id) => (
              <Select id={id} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => (
                  <option key={m} value={m}>
                    {METHOD_LABEL[m]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Payment reference (optional)" hint="A card slip or transfer number. Shelfwise doesn't take payments itself.">
            {(id) => <Input id={id} maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} />}
          </Field>
          <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
        </form>
      )}
    </Modal>
  )
}

/** Waives what is left of a fine, with a reason that goes into the activity log. */
export function WaiveDialog({ fine, onClose }: { fine: Fine | null; onClose: () => void }) {
  const money = useMoney()
  const toast = useToast()
  const refresh = useRefreshFines()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => setNote(''), [fine])

  const waive = async () => {
    if (!fine) return
    setBusy(true)
    try {
      await finesApi.waive(fine.id, note.trim() || undefined)
      toast.success(`Waived ${money(fine.balance)}`)
      refresh()
      onClose()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={!!fine}
      onClose={onClose}
      title="Waive this fine?"
      description={
        fine
          ? `${money(fine.balance)} still owed by ${fine.memberName}${fine.paidAmount > 0 ? `. The ${money(fine.paidAmount)} already paid stays paid.` : ''}`
          : undefined
      }
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Keep it
          </Button>
          <Button loading={busy} onClick={waive}>
            Waive fine
          </Button>
        </>
      }
    >
      <Field label="Reason" hint="Recorded in the activity log with your name. You can't waive a fine on your own account.">
        {(id) => <Textarea id={id} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. First late return" />}
      </Field>
    </Modal>
  )
}

/** One fine with every payment taken against it and how it was settled. */
export function FineDetailDialog({ fineId, onClose }: { fineId: number | null; onClose: () => void }) {
  const money = useMoney()
  const detail = useQuery({ queryKey: ['fines', 'detail', fineId], queryFn: () => finesApi.get(fineId!), enabled: fineId !== null })
  const f = detail.data?.fine
  return (
    <Modal open={fineId !== null} onClose={onClose} title={fineId !== null ? `Charge ${fineRef(fineId)}` : ''} size="md">
      {detail.isLoading && <Skeleton className="h-32" />}
      {detail.isError && <EmptyState title="Couldn't load this fine" description={errorMessage(detail.error)} />}
      {f && (
        <div className="space-y-4 text-sm">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
            <dt className="text-slate-500">Member</dt>
            <dd className="text-right font-medium">
              {f.memberName} <span className="font-mono text-xs text-slate-500">{f.memberCard}</span>
            </dd>
            <dt className="text-slate-500">Reason</dt>
            <dd className="text-right">{REASON_LABEL[f.reason]}</dd>
            {f.bookTitle && (
              <>
                <dt className="text-slate-500">Book</dt>
                <dd className="text-right">{f.bookTitle}</dd>
              </>
            )}
            {f.note && (
              <>
                <dt className="text-slate-500">Note</dt>
                <dd className="text-right">{f.note}</dd>
              </>
            )}
            <dt className="text-slate-500">Charged</dt>
            <dd className="text-right">
              {money(f.amount)} on {formatDate(f.createdAt)}
            </dd>
            <dt className="text-slate-500">Paid so far</dt>
            <dd className="text-right">{money(f.paidAmount)}</dd>
            <dt className="text-slate-500">Still owed</dt>
            <dd className="text-right font-semibold">{money(f.balance)}</dd>
            <dt className="text-slate-500">Status</dt>
            <dd className="text-right">
              <FineStatusBadge status={f.status} />
              {f.resolvedAt && (
                <span className="mt-0.5 block text-xs text-slate-500">
                  {formatDateTime(f.resolvedAt)}
                  {f.resolvedByName ? ` by ${f.resolvedByName}` : ''}
                </span>
              )}
            </dd>
          </dl>
          <div>
            <h3 className="mb-2 font-semibold text-slate-800 dark:text-slate-200">Payments</h3>
            {detail.data!.payments.length === 0 ? (
              <p className="text-slate-500">
                {f.status === 'PAID' ? 'Paid before payments were recorded one by one, so there is no receipt.' : 'No payments yet.'}
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {detail.data!.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <span>
                      <span className="font-semibold tabular-nums">{money(p.amount)}</span> · {METHOD_LABEL[p.method]}
                      <span className="block text-xs text-slate-500">
                        {formatDateTime(p.paidAt)} · {p.receivedByName ?? 'Library staff'} · {receiptNo(p.id)}
                      </span>
                    </span>
                    <PaymentReceiptButton payment={p} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
