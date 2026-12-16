import { ScanButton } from '../components/ScanButton'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDownToLine, ArrowUpFromLine, CheckCircle2, CircleAlert, ScanBarcode, Search, UserRound } from 'lucide-react'
import { loansApi, usersApi, type LoanFilter } from '../api/endpoints'
import type { Loan, ReturnResult, User } from '../api/types'
import { ApiError, errorMessage } from '../api/client'
import { useToast } from '../hooks/toast'
import { useMoney, useSettings } from '../hooks/settings'
import { useDebounce } from '../hooks/useDebounce'
import { formatDate } from '../lib/format'
import { Avatar } from '../components/Avatar'
import { LoansTable } from '../components/LoansTable'
import { Pagination } from '../components/Pagination'
import { UserStatusBadge } from '../components/StatusBadge'
import { Button, Card, CardHeader, EmptyState, Input, PageHeader, Skeleton, Tabs } from '../components/ui'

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
  const qc = useQueryClient()
  const [card, setCard] = useState('')
  const [barcode, setBarcode] = useState(initialBarcode)
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState<Loan | null>(null)
  const barcodeRef = useRef<HTMLInputElement>(null)
  const debouncedCard = useDebounce(card.trim(), 350)

  const member = useQuery({
    queryKey: ['users', 'by-card', debouncedCard],
    queryFn: () => usersApi.byCard(debouncedCard),
    enabled: debouncedCard.length >= 3,
    retry: false,
  })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!card.trim() || !barcode.trim()) {
      toast.error('Enter both a library card number and a copy barcode')
      return
    }
    setBusy(true)
    try {
      const loan = await loansApi.checkout({ cardNumber: card.trim(), barcode: barcode.trim() })
      setLast(loan)
      setBarcode('')
      toast.success(`Checked out “${loan.bookTitle}” to ${loan.memberName}`)
      for (const k of [['loans'], ['dashboard'], ['users'], ['book'], ['books'], ['holds']]) void qc.invalidateQueries({ queryKey: k })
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
            <ArrowUpFromLine className="size-4 text-indigo-500" /> Check out
          </span>
        }
        description="Scan or type the member's card, then each copy's barcode."
      />
      <form onSubmit={submit} className="space-y-4 p-5">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <UserRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              aria-label="Library card number"
              autoFocus={autoFocus}
              placeholder="Library card number, e.g. LIB-000123"
              value={card}
              onChange={(e) => setCard(e.target.value.toUpperCase())}
              className="pl-9 font-mono"
              autoComplete="off"
            />
          </div>
          <ScanButton
            label="Scan the library card"
            onScan={(code) => {
              setCard(code.toUpperCase())
              barcodeRef.current?.focus()
            }}
          />
        </div>
        {member.isFetching && <Skeleton className="h-28" />}
        {member.data && !member.isFetching && <MemberPreview member={member.data} />}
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
              onChange={(e) => setBarcode(e.target.value.toUpperCase())}
              className="pl-9 font-mono"
              autoComplete="off"
            />
          </div>
          <ScanButton label="Scan the copy's barcode" onScan={(code) => setBarcode(code.toUpperCase())} />
        </div>
        <Button type="submit" className="w-full" loading={busy}>
          Check out
        </Button>
        {last && (
          <div className="flex items-start gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            <p>
              <b>{last.bookTitle}</b> is due back on <b>{formatDate(last.dueAt)}</b>.
            </p>
          </div>
        )}
      </form>
    </Card>
  )
}

function ReturnPanel({ autoFocus }: { autoFocus?: boolean }) {
  const toast = useToast()
  const money = useMoney()
  const qc = useQueryClient()
  const [barcode, setBarcode] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ReturnResult | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!barcode.trim()) return
    setBusy(true)
    try {
      const r = await loansApi.returnByBarcode(barcode.trim())
      setResult(r)
      setBarcode('')
      toast.success(`Returned “${r.loan.bookTitle}”`)
      for (const k of [['loans'], ['dashboard'], ['users'], ['book'], ['books'], ['holds'], ['fines']]) void qc.invalidateQueries({ queryKey: k })
    } catch (err) {
      setResult(null)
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
            <ArrowDownToLine className="size-4 text-emerald-500" /> Quick return
          </span>
        }
        description="Scan a barcode to check a copy back in."
      />
      <form onSubmit={submit} className="space-y-4 p-5">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <ScanBarcode className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              aria-label="Barcode to return"
              autoFocus={autoFocus}
              placeholder="Copy barcode"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value.toUpperCase())}
              className="pl-9 font-mono"
              autoComplete="off"
            />
          </div>
          <ScanButton label="Scan the copy to return" onScan={(code) => setBarcode(code.toUpperCase())} />
        </div>
        <Button type="submit" variant="secondary" className="w-full" loading={busy}>
          Return
        </Button>
        {result && (
          <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
            <p className="font-medium text-slate-900 dark:text-white">{result.loan.bookTitle}</p>
            <p className="text-slate-500">
              From {result.loan.memberName} · {result.loan.overdue || result.fine ? 'returned late' : 'returned on time'}
            </p>
            {result.fine && (
              <p className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
                <CircleAlert className="size-4" /> Overdue fine of {money(result.fine.amount)} added to their account.
              </p>
            )}
            {result.holdReadyFor ? (
              <p className="flex items-center gap-2 rounded-md bg-violet-50 px-2 py-1.5 text-violet-800 dark:bg-violet-500/10 dark:text-violet-300">
                <CircleAlert className="size-4" /> Put this copy on the hold shelf for <b>{result.holdReadyFor.memberName}</b>.
              </p>
            ) : (
              <p className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="size-4" /> Back on the shelf.
              </p>
            )}
          </div>
        )}
      </form>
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

export default function CirculationPage() {
  const [params, setParams] = useSearchParams()
  const tab = (TABS.find((t) => t.value === params.get('tab'))?.value ?? 'ACTIVE') as LoanFilter
  const [page, setPage] = useState(0)
  const [q, setQ] = useState('')
  const debouncedQ = useDebounce(q.trim(), 300)

  useEffect(() => setPage(0), [tab, debouncedQ])

  const loans = useQuery({
    queryKey: ['loans', tab, debouncedQ, page],
    queryFn: () => loansApi.list({ status: tab, q: debouncedQ || undefined, page, size: 20 }),
    placeholderData: keepPreviousData,
  })

  return (
    <>
      <PageHeader title="Circulation desk" description="Lend and return books, renew loans and keep an eye on what's overdue." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CheckoutPanel initialBarcode={params.get('barcode') ?? ''} autoFocus={params.get('focus') === 'checkout'} />
        <ReturnPanel autoFocus={params.get('focus') === 'return'} />
      </div>

      <Card className="mt-6">
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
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
          <div className="relative sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              type="search"
              aria-label="Search loans"
              placeholder="Title, member or barcode"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="pl-9"
            />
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
              emptyTitle={tab === 'OVERDUE' ? 'Nothing overdue. Nice!' : 'No loans here'}
            />
            <div className="px-4">
              <Pagination page={loans.data.page} totalPages={loans.data.totalPages} totalElements={loans.data.totalElements} onChange={setPage} />
            </div>
          </>
        )}
      </Card>
    </>
  )
}
