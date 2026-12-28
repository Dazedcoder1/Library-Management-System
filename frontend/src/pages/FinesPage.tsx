import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { CircleSlash, HandCoins, Plus, ReceiptText, Search, Wallet } from 'lucide-react'
import { finesApi, paymentsApi, type FineSort } from '../api/endpoints'
import { errorMessage } from '../api/client'
import type { FineReason } from '../api/types'
import { useMoney } from '../hooks/settings'
import { useDebounce } from '../hooks/useDebounce'
import { RANGE_PRESETS, presetRange } from '../lib/dateRange'
import { FinesTable } from '../components/FinesTable'
import { AddFineModal } from '../components/AddFineModal'
import { Pagination } from '../components/Pagination'
import { REASON_LABEL } from '../components/PaymentReceipt'
import { PaymentsTable } from '../components/PaymentsTable'
import { StatCard } from '../components/StatCard'
import { Button, Card, EmptyState, Input, PageHeader, Select, Skeleton, Tabs } from '../components/ui'

type Tab = 'UNPAID' | 'PAID' | 'WAIVED' | 'ALL' | 'PAYMENTS'

const TABS: { value: Tab; label: string; empty: string }[] = [
  { value: 'UNPAID', label: 'Owed', empty: 'Nothing is owed' },
  { value: 'PAID', label: 'Paid', empty: 'No paid fines' },
  { value: 'WAIVED', label: 'Waived', empty: 'No waived fines' },
  { value: 'ALL', label: 'All fines', empty: 'No fines yet' },
  { value: 'PAYMENTS', label: 'Payments', empty: 'No payments recorded yet' },
]

const SORTS: { value: FineSort; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'largest', label: 'Most owed first' },
  { value: 'member', label: 'Member name' },
]

const PERIODS = RANGE_PRESETS.filter((p) => p.value !== 'custom')

export default function FinesPage() {
  const money = useMoney()
  const [params, setParams] = useSearchParams()
  const tab = (TABS.some((t) => t.value === params.get('status')) ? params.get('status') : 'UNPAID') as Tab
  const sort = (SORTS.some((s) => s.value === params.get('sort')) ? params.get('sort') : 'newest') as FineSort
  const reason = (Object.keys(REASON_LABEL).includes(params.get('reason') ?? '') ? params.get('reason') : '') as FineReason | ''
  const period = PERIODS.some((p) => p.value === params.get('period')) ? params.get('period')! : '30'
  const [q, setQ] = useState(() => params.get('q') ?? '')
  const debouncedQ = useDebounce(q.trim(), 300)
  const [page, setPage] = useState(0)
  const [adding, setAdding] = useState(false)

  const update = (key: string, value: string | null) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
    setPage(0)
  }
  useEffect(() => {
    if ((params.get('q') ?? '') !== debouncedQ) update('q', debouncedQ || null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ])

  const range = presetRange(Number(period))
  const summary = useQuery({ queryKey: ['fines', 'summary', range.from, range.to], queryFn: () => finesApi.summary(range) })
  const fines = useQuery({
    queryKey: ['fines', tab, debouncedQ, reason, sort, page],
    queryFn: ({ signal }) => finesApi.list({ status: tab as Exclude<Tab, 'PAYMENTS'>, q: debouncedQ || undefined, reason: reason || undefined, sort, page, size: 20 }, signal),
    placeholderData: keepPreviousData,
    enabled: tab !== 'PAYMENTS',
  })
  const payments = useQuery({
    queryKey: ['payments', page],
    queryFn: () => paymentsApi.list({ page, size: 20 }),
    placeholderData: keepPreviousData,
    enabled: tab === 'PAYMENTS',
  })

  const s = summary.data
  const periodLabel = PERIODS.find((p) => p.value === period)!.label
  const list = tab === 'PAYMENTS' ? payments : fines
  return (
    <>
      <PageHeader
        title="Fines and payments"
        description="What members owe, payments taken at the desk and waivers. Shelfwise records payments; it doesn't take card or online payments itself."
        actions={
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus className="size-4" /> Add charge
          </Button>
        }
      />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300">Overview</h2>
        <Select
          aria-label="Period for collected and waived"
          value={period}
          onChange={(e) => update('period', e.target.value === '30' ? null : e.target.value)}
          className="sm:w-44"
        >
          {PERIODS.map((p) => (
            <option key={p.value} value={p.value}>
              Last {p.label}
            </option>
          ))}
        </Select>
      </div>
      <section aria-label="Fines overview" className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Owed now"
          value={s ? money(s.outstanding.amount) : '…'}
          icon={<Wallet className="size-5" />}
          tone="red"
          hint={s ? `${s.outstanding.count} ${s.outstanding.count === 1 ? 'fine' : 'fines'}, ${s.partlyPaid} part paid` : undefined}
        />
        <StatCard
          label="Owed by kind"
          value={s ? money(s.outstandingOverdue) : '…'}
          icon={<ReceiptText className="size-5" />}
          tone="amber"
          hint={s ? `Late fees. Lost items ${money(s.outstandingLost)}, other ${money(s.outstandingOther)}` : undefined}
        />
        <StatCard
          label={`Collected, last ${periodLabel}`}
          value={s ? money(s.collected.amount) : '…'}
          icon={<HandCoins className="size-5" />}
          tone="green"
          hint={s ? `${s.collected.count} ${s.collected.count === 1 ? 'payment' : 'payments'}, ${s.paidInFull} paid in full` : undefined}
        />
        <StatCard
          label={`Waived, last ${periodLabel}`}
          value={s ? money(s.waived.amount) : '…'}
          icon={<CircleSlash className="size-5" />}
          tone="blue"
          hint={
            s ? `${s.waived.count} waived. Charged ${money(s.charged.amount)} in ${s.charged.count} ${s.charged.count === 1 ? 'fine' : 'fines'}` : undefined
          }
        />
      </section>
      {summary.isError && <p className="mb-4 text-sm text-rose-600">{errorMessage(summary.error)}</p>}

      <Card>
        <div className="space-y-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="overflow-x-auto">
            <Tabs value={tab} onChange={(v) => update('status', v === 'UNPAID' ? null : v)} items={TABS.map(({ value, label }) => ({ value, label }))} />
          </div>
          {tab !== 'PAYMENTS' && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                <Input
                  type="search"
                  aria-label="Search fines"
                  placeholder="Member, card, book or note"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  className="pl-9"
                />
              </div>
              <Select aria-label="Reason" value={reason} onChange={(e) => update('reason', e.target.value || null)} className="sm:w-44">
                <option value="">Every reason</option>
                {(Object.keys(REASON_LABEL) as FineReason[]).map((r) => (
                  <option key={r} value={r}>
                    {REASON_LABEL[r]}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Sort fines"
                value={sort}
                onChange={(e) => update('sort', e.target.value === 'newest' ? null : e.target.value)}
                className="sm:w-48"
              >
                {SORTS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>
        {list.isLoading && (
          <div className="space-y-2 p-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        )}
        {list.isError && <EmptyState title="Couldn't load this list" description={errorMessage(list.error)} />}
        {tab !== 'PAYMENTS' && fines.data && (
          <>
            <FinesTable
              fines={fines.data.content}
              showMember
              staffActions
              emptyTitle={debouncedQ || reason ? 'No fines match' : TABS.find((t) => t.value === tab)!.empty}
            />
            <div className="px-4">
              <Pagination page={fines.data.page} totalPages={fines.data.totalPages} totalElements={fines.data.totalElements} onChange={setPage} />
            </div>
          </>
        )}
        {tab === 'PAYMENTS' && payments.data && (
          <>
            <PaymentsTable payments={payments.data.content} empty={TABS.at(-1)!.empty} />
            <div className="px-4">
              <Pagination page={payments.data.page} totalPages={payments.data.totalPages} totalElements={payments.data.totalElements} onChange={setPage} />
            </div>
          </>
        )}
      </Card>
      <AddFineModal open={adding} onClose={() => setAdding(false)} />
    </>
  )
}
