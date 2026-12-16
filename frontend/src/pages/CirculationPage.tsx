import { ScanButton } from '../components/ScanButton'
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDownToLine, ArrowDownUp, ArrowUpFromLine, CheckCircle2, CircleAlert, ScanBarcode, Search, UserRound } from 'lucide-react'
import { loansApi, usersApi, type LoanFilter, type LoanSort } from '../api/endpoints'
import type { CheckoutPreview, Fine, Loan, ReturnPreview, User } from '../api/types'
import { ApiError, errorMessage } from '../api/client'
import { useToast } from '../hooks/toast'
import { useMoney, useSettings } from '../hooks/settings'
import { useDebounce } from '../hooks/useDebounce'
import { formatDate } from '../lib/format'
import { Avatar } from '../components/Avatar'
import { BookCover } from '../components/BookCover'
import { ConfirmButton } from '../components/ConfirmButton'
import { LoanDetailModal } from '../components/LoanDetailModal'
import { LoansTable } from '../components/LoansTable'
import { Pagination } from '../components/Pagination'
import { PrintReceiptButton, txRef } from '../components/Receipt'
import { CopyStatusBadge, UserStatusBadge } from '../components/StatusBadge'
import { Button, Card, CardHeader, EmptyState, Field, Input, PageHeader, Select, Skeleton, Tabs } from '../components/ui'

const REFRESH = [['loans'], ['dashboard'], ['users'], ['book'], ['books'], ['holds'], ['fines'], ['loan']]

/** Escape steps back out of a confirmation, the way it does in dialogs. */
const escapeTo = (cancel: () => void) => (e: KeyboardEvent) => {
  if (e.key === 'Escape') {
    e.preventDefault()
    cancel()
  }
}

/** The book and copy line shared by both confirmations. */
function CopyLine({ title, authors, coverUrl, barcode }: { title: string; authors: string; coverUrl: string | null; barcode: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-9 shrink-0">
        <BookCover title={title} coverUrl={coverUrl} size="sm" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{title}</p>
        <p className="truncate text-xs text-slate-500">{authors}</p>
        <p className="truncate font-mono text-[11px] text-slate-400">{barcode}</p>
      </div>
    </div>
  )
}

function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-[11px] uppercase tracking-wide text-slate-400">{k}</dt>
          <dd className="truncate font-medium text-slate-800 dark:text-slate-100">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

function Problems({ problems }: { problems: string[] }) {
  return (
    <ul className="space-y-1.5" aria-label="Why it can't be issued">
      {problems.map((p) => (
        <li key={p} className="flex items-start gap-2 text-sm text-rose-700 dark:text-rose-400">
          <CircleAlert className="mt-0.5 size-4 shrink-0" /> {p}
        </li>
      ))}
    </ul>
  )
}

function MemberPreview({ member }: { member: User }) {
  const money = useMoney()
  const settings = useSettings()
  const blocks: string[] = []
  if (member.status === 'SUSPENDED') blocks.push('Account is suspended')
  if (member.outstandingFines >= settings.fineBlockThreshold && settings.fineBlockThreshold > 0)
    blocks.push(`Unpaid fines of ${money(member.outstandingFines)} block borrowing`)
  if (member.activeLoans >= settings.maxActiveLoans) blocks.push(`Already has the maximum of ${settings.maxActiveLoans} loans`)

  return (
    <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <div className="flex items-center gap-3">
        <Avatar name={member.fullName} />
        <div className="min-w-0 flex-1">
          <Link to={`/members/${member.id}`} className="block truncate text-sm font-semibold text-slate-900 hover:text-indigo-600 dark:text-white">
            {member.fullName}
          </Link>
          <p className="truncate text-xs text-slate-500">{member.email}</p>
        </div>
        <UserStatusBadge status={member.status} />
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-slate-50 py-2 dark:bg-slate-800/60">
          <p className="text-sm font-semibold">
            {member.activeLoans}/{settings.maxActiveLoans}
          </p>
          <p className="text-[11px] text-slate-500">Loans</p>
        </div>
        <div className="rounded-lg bg-slate-50 py-2 dark:bg-slate-800/60">
          <p className={member.overdueLoans ? 'text-sm font-semibold text-rose-600' : 'text-sm font-semibold'}>{member.overdueLoans}</p>
          <p className="text-[11px] text-slate-500">Overdue</p>
        </div>
        <div className="rounded-lg bg-slate-50 py-2 dark:bg-slate-800/60">
          <p className={member.outstandingFines ? 'text-sm font-semibold text-rose-600' : 'text-sm font-semibold'}>{money(member.outstandingFines)}</p>
          <p className="text-[11px] text-slate-500">Fines</p>
        </div>
      </div>
      {blocks.length > 0 && (
        <ul className="mt-3 space-y-1">
          {blocks.map((b) => (
            <li key={b} className="flex items-center gap-2 text-xs text-rose-600 dark:text-rose-400">
              <CircleAlert className="size-3.5 shrink-0" /> {b}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function CheckoutPanel({ initialBarcode, autoFocus }: { initialBarcode: string; autoFocus?: boolean }) {
  const toast = useToast()
  const money = useMoney()
  const qc = useQueryClient()
  const [card, setCard] = useState('')
  const [barcode, setBarcode] = useState(initialBarcode)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<CheckoutPreview | null>(null)
  const [last, setLast] = useState<Loan | null>(null)
  const barcodeRef = useRef<HTMLInputElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const debouncedCard = useDebounce(card.trim(), 350)

  const member = useQuery({
    queryKey: ['users', 'by-card', debouncedCard],
    queryFn: () => usersApi.byCard(debouncedCard),
    enabled: debouncedCard.length >= 3,
    retry: false,
  })

  useEffect(() => {
    if (preview && preview.problems.length === 0) confirmRef.current?.focus()
  }, [preview])

  const cancel = () => {
    setPreview(null)
    barcodeRef.current?.focus()
  }

  /** Step one: the server checks everything and shows what the issue would do. */
  const check = async (e: FormEvent) => {
    e.preventDefault()
    if (!card.trim() || !barcode.trim()) {
      toast.error('Enter both a library card number and a copy barcode')
      return
    }
    setBusy(true)
    setLast(null)
    try {
      setPreview(await loansApi.previewCheckout({ cardNumber: card.trim(), barcode: barcode.trim() }))
    } catch (err) {
      setPreview(null)
      toast.error(err)
    } finally {
      setBusy(false)
    }
  }

  /** Step two: the issue itself, which the server checks again. */
  const confirm = async () => {
    if (!preview) return
    setBusy(true)
    try {
      const loan = await loansApi.checkout({ memberId: preview.member.id, barcode: preview.copy.barcode })
      setLast(loan)
      setPreview(null)
      setBarcode('')
      toast.success(`Checked out “${loan.bookTitle}” to ${loan.memberName}`)
      for (const k of REFRESH) void qc.invalidateQueries({ queryKey: k })
      barcodeRef.current?.focus()
    } catch (err) {
      toast.error(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader
        title={
          <span className="inline-flex items-center gap-2">
            <ArrowUpFromLine className="size-4 text-indigo-500" /> Issue
          </span>
        }
        description="Scan the member's card, then each copy. You confirm before anything is lent."
      />
      <form onSubmit={check} className="space-y-4 p-5">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <UserRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              aria-label="Library card number"
              autoFocus={autoFocus}
              placeholder="Library card number, e.g. LIB-000123"
              value={card}
              onChange={(e) => {
                setCard(e.target.value.toUpperCase())
                setPreview(null)
              }}
              className="pl-9 font-mono"
              autoComplete="off"
            />
          </div>
          <ScanButton
            label="Scan the library card"
            onScan={(code) => {
              setCard(code.toUpperCase())
              setPreview(null)
              barcodeRef.current?.focus()
            }}
          />
        </div>
        {!preview && member.isFetching && <Skeleton className="h-28" />}
        {!preview && member.data && !member.isFetching && <MemberPreview member={member.data} />}
        {member.isError && !member.isFetching && (
          <p className="text-xs text-rose-600 dark:text-rose-400">
            {member.error instanceof ApiError && member.error.status === 404 ? 'No member has that card number.' : errorMessage(member.error)}
          </p>
        )}
        <div className="flex gap-2">
          <div className="relative flex-1">
            <ScanBarcode className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              ref={barcodeRef}
              aria-label="Copy barcode"
              placeholder="Copy barcode"
              value={barcode}
              onChange={(e) => {
                setBarcode(e.target.value.toUpperCase())
                setPreview(null)
              }}
              className="pl-9 font-mono"
              autoComplete="off"
            />
          </div>
          <ScanButton
            label="Scan the copy's barcode"
            onScan={(code) => {
              setBarcode(code.toUpperCase())
              setPreview(null)
            }}
          />
        </div>
        {!preview && (
          <Button type="submit" className="w-full" loading={busy}>
            Check and review
          </Button>
        )}
      </form>

      {preview && (
        <section
          aria-label="Confirm the issue"
          onKeyDown={escapeTo(cancel)}
          className="space-y-4 border-t border-slate-100 p-5 dark:border-slate-800"
        >
          <div className="flex items-center gap-3">
            <Avatar name={preview.member.fullName} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{preview.member.fullName}</p>
              <p className="truncate font-mono text-[11px] text-slate-400">{preview.member.cardNumber}</p>
            </div>
            <UserStatusBadge status={preview.member.status} />
          </div>
          <CopyLine
            title={preview.copy.bookTitle}
            authors={preview.copy.bookAuthors}
            coverUrl={preview.copy.coverUrl}
            barcode={preview.copy.barcode}
          />
          <Facts
            items={[
              ['Due back', formatDate(preview.dueAt)],
              ['Loan length', `${preview.loanDays} days`],
              ['Books out', `${preview.member.activeLoans} of ${preview.maxActiveLoans}`],
              ['Unpaid fines', money(preview.member.outstandingFines)],
              ['Copy', <CopyStatusBadge key="s" status={preview.copy.status} />],
              ['Shelf', preview.copy.shelfLocation ?? '—'],
            ]}
          />
          {preview.fulfilsHold && preview.problems.length === 0 && (
            <p className="text-sm text-violet-700 dark:text-violet-300">This collects {preview.member.fullName}'s hold on the book.</p>
          )}
          {preview.problems.length > 0 ? (
            <>
              <Problems problems={preview.problems} />
              <Button variant="outline" className="w-full" onClick={cancel}>
                Start again
              </Button>
            </>
          ) : (
            <div className="flex gap-2">
              <Button variant="outline" onClick={cancel} disabled={busy}>
                Cancel
              </Button>
              <Button ref={confirmRef} className="flex-1" loading={busy} onClick={confirm}>
                Confirm issue
              </Button>
            </div>
          )}
        </section>
      )}

      {last && !preview && (
        <section aria-label="Completed issue" className="border-t border-slate-100 p-5 dark:border-slate-800">
          <div className="flex items-start gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            <p className="min-w-0">
              <b>{last.bookTitle}</b> is lent to {last.memberName}, due back on <b>{formatDate(last.dueAt)}</b>.
              <span className="block font-mono text-[11px] opacity-80">{txRef(last.id)}</span>
            </p>
          </div>
          <div className="mt-3 flex justify-end">
            <PrintReceiptButton loan={last} kind="ISSUE" />
          </div>
        </section>
      )}
    </Card>
  )
}

interface ReturnDone {
  loan: Loan
  charges: Fine[]
  holdReadyFor: { holdId: number; memberName: string } | null
}

function ReturnPanel({ autoFocus }: { autoFocus?: boolean }) {
  const toast = useToast()
  const money = useMoney()
  const settings = useSettings()
  const qc = useQueryClient()
  const [barcode, setBarcode] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<ReturnPreview | null>(null)
  const [condition, setCondition] = useState<'GOOD' | 'DAMAGED'>('GOOD')
  const [charge, setCharge] = useState('')
  const [note, setNote] = useState('')
  const [done, setDone] = useState<ReturnDone | null>(null)
  const barcodeRef = useRef<HTMLInputElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (preview) confirmRef.current?.focus()
  }, [preview])

  const reset = () => {
    setPreview(null)
    setCondition('GOOD')
    setCharge('')
    setNote('')
  }
  const cancel = () => {
    reset()
    barcodeRef.current?.focus()
  }
  const finish = (d: ReturnDone, message: string) => {
    setDone(d)
    reset()
    setBarcode('')
    toast.success(message)
    for (const k of REFRESH) void qc.invalidateQueries({ queryKey: k })
    barcodeRef.current?.focus()
  }

  const check = async (e: FormEvent) => {
    e.preventDefault()
    if (!barcode.trim()) return
    setBusy(true)
    setDone(null)
    try {
      reset()
      setPreview(await loansApi.previewReturn(barcode.trim()))
    } catch (err) {
      toast.error(err)
    } finally {
      setBusy(false)
    }
  }

  const confirm = async () => {
    if (!preview) return
    const amount = charge.trim() === '' ? undefined : Number(charge)
    if (amount !== undefined && !(amount > 0)) {
      toast.error('Enter a damage charge above zero, or leave it empty')
      return
    }
    setBusy(true)
    try {
      const r = await loansApi.returnLoan(preview.loan.id, {
        condition,
        damageCharge: condition === 'DAMAGED' ? amount : undefined,
        note: condition === 'DAMAGED' && note.trim() ? note.trim() : undefined,
      })
      finish(
        { loan: r.loan, charges: [r.fine, r.damageFine].filter((f): f is Fine => f !== null), holdReadyFor: r.holdReadyFor },
        `Returned “${r.loan.bookTitle}”`,
      )
    } catch (err) {
      toast.error(err)
    } finally {
      setBusy(false)
    }
  }

  const markLost = async () => {
    if (!preview) return
    try {
      await loansApi.markLost(preview.loan.id)
      const detail = await loansApi.get(preview.loan.id)
      finish({ loan: detail, charges: detail.fines, holdReadyFor: null }, 'Marked as lost')
    } catch (err) {
      toast.error(err)
    }
  }

  return (
    <Card>
      <CardHeader
        title={
          <span className="inline-flex items-center gap-2">
            <ArrowDownToLine className="size-4 text-emerald-500" /> Return
          </span>
        }
        description="Scan a copy to see its loan and any late fee, then confirm."
      />
      <form onSubmit={check} className="space-y-4 p-5">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <ScanBarcode className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              ref={barcodeRef}
              aria-label="Barcode to return"
              autoFocus={autoFocus}
              placeholder="Copy barcode"
              value={barcode}
              onChange={(e) => {
                setBarcode(e.target.value.toUpperCase())
                reset()
              }}
              className="pl-9 font-mono"
              autoComplete="off"
            />
          </div>
          <ScanButton
            label="Scan the copy to return"
            onScan={(code) => {
              setBarcode(code.toUpperCase())
              reset()
            }}
          />
        </div>
        {!preview && (
          <Button type="submit" variant="secondary" className="w-full" loading={busy}>
            Check and review
          </Button>
        )}
      </form>

      {preview && (
        <section
          aria-label="Confirm the return"
          onKeyDown={escapeTo(cancel)}
          className="space-y-4 border-t border-slate-100 p-5 dark:border-slate-800"
        >
          <CopyLine
            title={preview.loan.bookTitle}
            authors={preview.loan.bookAuthors}
            coverUrl={preview.loan.coverUrl}
            barcode={preview.loan.barcode}
          />
          <Facts
            items={[
              ['Member', preview.loan.memberName],
              ['Card', <span key="c" className="font-mono text-xs">{preview.loan.memberCard}</span>],
              ['Issued', formatDate(preview.loan.checkedOutAt)],
              ['Due', formatDate(preview.loan.dueAt)],
              ['Late by', preview.daysLate === 0 ? 'On time' : `${preview.daysLate} ${preview.daysLate === 1 ? 'day' : 'days'}`],
              ['Late fee', money(preview.overdueFine)],
            ]}
          />
          <fieldset>
            <legend className="text-sm font-medium text-slate-700 dark:text-slate-200">Condition</legend>
            <div className="mt-2 flex gap-4">
              {(['GOOD', 'DAMAGED'] as const).map((c) => (
                <label key={c} className="inline-flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="return-condition"
                    value={c}
                    checked={condition === c}
                    onChange={() => setCondition(c)}
                    className="accent-indigo-600"
                  />
                  {c === 'GOOD' ? 'Good' : 'Damaged'}
                </label>
              ))}
            </div>
          </fieldset>
          {condition === 'DAMAGED' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Damage charge" hint="Optional. Leave empty to charge nothing now.">
                {(id) => (
                  <Input id={id} type="number" min="0.01" step="0.01" inputMode="decimal" value={charge} onChange={(e) => setCharge(e.target.value)} />
                )}
              </Field>
              <Field label="Note" hint="Shown on the member's charge.">
                {(id) => <Input id={id} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Water damage" />}
              </Field>
              <p className="text-xs text-slate-500 sm:col-span-2">The copy goes to the repair shelf instead of the next reader.</p>
            </div>
          ) : (
            preview.nextInLine && (
              <p className="text-sm text-violet-700 dark:text-violet-300">
                It goes to the hold shelf for <b>{preview.nextInLine}</b>.
              </p>
            )
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={cancel} disabled={busy}>
              Cancel
            </Button>
            <ConfirmButton
              variant="ghost"
              disabled={busy}
              title="Mark as lost?"
              message={`“${preview.loan.bookTitle}” (${preview.loan.barcode}) will be marked lost and ${preview.loan.memberName} will be charged the lost item fee of ${money(settings.lostItemFee)}.`}
              confirmLabel="Mark lost"
              onConfirm={markLost}
            >
              Lost
            </ConfirmButton>
            <Button ref={confirmRef} className="min-w-32 flex-1" loading={busy} onClick={confirm}>
              Confirm return
            </Button>
          </div>
        </section>
      )}

      {done && !preview && (
        <section aria-label="Completed return" className="space-y-2 border-t border-slate-100 p-5 text-sm dark:border-slate-800">
          <p className="font-medium text-slate-900 dark:text-white">{done.loan.bookTitle}</p>
          <p className="text-slate-500">
            From {done.loan.memberName} · <span className="font-mono text-xs">{txRef(done.loan.id)}</span>
          </p>
          {done.charges.map((f) => (
            <p key={f.id} className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
              <CircleAlert className="size-4 shrink-0" /> {money(f.amount)} {f.reason === 'OVERDUE' ? 'late fee' : f.reason === 'LOST' ? 'replacement fee' : 'damage charge'} added to their account.
            </p>
          ))}
          {done.loan.status === 'LOST' ? (
            <p className="text-slate-500">The copy is marked lost.</p>
          ) : done.loan.returnCondition === 'DAMAGED' ? (
            <p className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
              <CircleAlert className="size-4 shrink-0" /> Put this copy on the repair shelf.
            </p>
          ) : done.holdReadyFor ? (
            <p className="flex items-center gap-2 rounded-md bg-violet-50 px-2 py-1.5 text-violet-800 dark:bg-violet-500/10 dark:text-violet-300">
              <CircleAlert className="size-4 shrink-0" /> Put this copy on the hold shelf for <b>{done.holdReadyFor.memberName}</b>.
            </p>
          ) : (
            <p className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="size-4 shrink-0" /> Back on the shelf.
            </p>
          )}
          <div className="flex justify-end pt-1">
            <PrintReceiptButton loan={done.loan} kind="RETURN" charges={done.charges} />
          </div>
        </section>
      )}
    </Card>
  )
}

const TABS: { value: LoanFilter; label: string }[] = [
  { value: 'ACTIVE', label: 'On loan' },
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'RETURNED', label: 'Returned' },
  { value: 'LOST', label: 'Lost' },
  { value: 'ALL', label: 'All' },
]

const SORTS: { value: string; label: string; sort?: LoanSort; dir?: 'asc' | 'desc' }[] = [
  { value: '', label: 'Default order' },
  { value: 'checkedOut-desc', label: 'Newest issued', sort: 'checkedOut', dir: 'desc' },
  { value: 'checkedOut-asc', label: 'Oldest issued', sort: 'checkedOut', dir: 'asc' },
  { value: 'due-asc', label: 'Due soonest', sort: 'due', dir: 'asc' },
  { value: 'returned-desc', label: 'Latest returned', sort: 'returned', dir: 'desc' },
  { value: 'title-asc', label: 'Title A to Z', sort: 'title', dir: 'asc' },
  { value: 'member-asc', label: 'Member A to Z', sort: 'member', dir: 'asc' },
]

export default function CirculationPage() {
  const [params, setParams] = useSearchParams()
  const tab = (TABS.find((t) => t.value === params.get('tab'))?.value ?? 'ACTIVE') as LoanFilter
  const [page, setPage] = useState(0)
  const [q, setQ] = useState('')
  const [order, setOrder] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const debouncedQ = useDebounce(q.trim(), 300)
  const sort = SORTS.find((s) => s.value === order) ?? SORTS[0]

  useEffect(() => setPage(0), [tab, debouncedQ, order])

  const loans = useQuery({
    queryKey: ['loans', tab, debouncedQ, page, order],
    queryFn: () => loansApi.list({ status: tab, q: debouncedQ || undefined, page, size: 20, sort: sort.sort, dir: sort.dir }),
    placeholderData: keepPreviousData,
  })

  return (
    <>
      <PageHeader title="Circulation desk" description="Issue and return books, renew loans and look back through every transaction." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CheckoutPanel initialBarcode={params.get('barcode') ?? ''} autoFocus={params.get('focus') === 'checkout'} />
        <ReturnPanel autoFocus={params.get('focus') === 'return'} />
      </div>

      <Card className="mt-6">
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Transactions</h2>
            <Tabs
              value={tab}
              onChange={(v) => {
                const next = new URLSearchParams(params)
                next.set('tab', v)
                next.delete('barcode')
                setParams(next, { replace: true })
              }}
              items={TABS}
            />
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input
                type="search"
                aria-label="Search loans"
                placeholder="Title, member, card, barcode or TX- reference"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className="pl-9"
              />
            </div>
            <div className="relative sm:w-52">
              <ArrowDownUp className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Select aria-label="Sort loans" value={order} onChange={(e) => setOrder(e.target.value)} className="w-full pl-9">
                {SORTS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </div>
        {loans.isLoading && (
          <div className="space-y-2 p-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        )}
        {loans.isError && <EmptyState title="Couldn't load loans" description={errorMessage(loans.error)} />}
        {loans.data && (
          <>
            <LoansTable
              loans={loans.data.content}
              showMember
              staffActions
              onOpen={(l) => setOpen(l.id)}
              emptyTitle={tab === 'OVERDUE' ? 'Nothing overdue. Nice!' : 'No loans here'}
            />
            <div className="px-4">
              <Pagination page={loans.data.page} totalPages={loans.data.totalPages} totalElements={loans.data.totalElements} onChange={setPage} />
            </div>
          </>
        )}
      </Card>
      <LoanDetailModal loanId={open} onClose={() => setOpen(null)} />
    </>
  )
}
