import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookmarkCheck, BookmarkX, Clock, Hourglass, ListOrdered, Search, TimerReset } from 'lucide-react'
import { holdsApi, type HoldFilter, type HoldSort } from '../api/endpoints'
import { errorMessage } from '../api/client'
import { useToast } from '../hooks/toast'
import { useDebounce } from '../hooks/useDebounce'
import { HoldsTable } from '../components/HoldsTable'
import { Pagination } from '../components/Pagination'
import { StatCard } from '../components/StatCard'
import { Button, Card, EmptyState, Input, PageHeader, Select, Skeleton, Tabs } from '../components/ui'

const TABS: { value: HoldFilter; label: string; empty: string }[] = [
  { value: 'READY', label: 'Ready for pickup', empty: 'Nothing on the hold shelf' },
  { value: 'WAITING', label: 'Waiting', empty: 'No holds waiting' },
  { value: 'ACTIVE', label: 'All active', empty: 'No active holds' },
  { value: 'FULFILLED', label: 'Collected', empty: 'No collected holds' },
  { value: 'EXPIRED', label: 'Expired', empty: 'No expired holds' },
  { value: 'CANCELLED', label: 'Cancelled', empty: 'No cancelled holds' },
  { value: 'ALL', label: 'Everything', empty: 'No holds yet' },
]

const SORTS: { value: HoldSort; label: string }[] = [
  { value: 'queue', label: 'Queue order' },
  { value: 'expiring', label: 'Pickup ends soonest' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'newest', label: 'Newest first' },
  { value: 'book', label: 'Book title' },
]

export default function HoldsPage() {
  const toast = useToast()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const tab = (TABS.some((t) => t.value === params.get('status')) ? params.get('status') : 'READY') as HoldFilter
  const sort = (SORTS.some((s) => s.value === params.get('sort')) ? params.get('sort') : 'queue') as HoldSort
  const [q, setQ] = useState(() => params.get('q') ?? '')
  const debouncedQ = useDebounce(q.trim(), 300)
  const [page, setPage] = useState(0)
  const [expiring, setExpiring] = useState(false)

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

  const summary = useQuery({ queryKey: ['holds', 'summary'], queryFn: holdsApi.summary })
  const holds = useQuery({
    queryKey: ['holds', tab, debouncedQ, sort, page],
    queryFn: ({ signal }) => holdsApi.list({ status: tab, q: debouncedQ || undefined, sort, page, size: 20 }, signal),
    placeholderData: keepPreviousData,
  })

  const expireNow = async () => {
    setExpiring(true)
    try {
      const { expired } = await holdsApi.expire()
      toast.success(
        expired === 0
          ? 'No holds were past their pickup time.'
          : `Expired ${expired} ${expired === 1 ? 'hold' : 'holds'}. Their copies went to the next person waiting.`,
      )
      for (const k of [['holds'], ['dashboard'], ['books'], ['book']]) void qc.invalidateQueries({ queryKey: k })
    } catch (e) {
      toast.error(e)
    } finally {
      setExpiring(false)
    }
  }

  const s = summary.data
  return (
    <>
      <PageHeader
        title="Reservations"
        description="Books members have reserved, in the order they asked. Ready holds are waiting on the hold shelf."
        actions={
          <Button size="sm" variant="outline" loading={expiring} onClick={expireNow} title="Holds also expire by themselves every 15 minutes">
            <TimerReset className="size-4" /> Expire overdue pickups
          </Button>
        }
      />

      <section aria-label="Reservations overview" className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Active reservations"
          value={s ? s.active : '…'}
          icon={<ListOrdered className="size-5" />}
          hint={s ? `${s.waiting} waiting, ${s.ready} ready` : undefined}
        />
        <StatCard
          label="Ready for pickup"
          value={s ? s.ready : '…'}
          icon={<BookmarkCheck className="size-5" />}
          tone="green"
          hint={s ? (s.expiringWithinDay > 0 ? `${s.expiringWithinDay} must be collected within a day` : 'None about to expire') : undefined}
        />
        <StatCard
          label="Average wait"
          value={s ? (s.averageWaitDays === null ? 'Not enough data' : `${s.averageWaitDays} ${s.averageWaitDays === 1 ? 'day' : 'days'}`) : '…'}
          icon={<Hourglass className="size-5" />}
          tone="blue"
          hint={s && s.waitSample > 0 ? `From placing to ready, ${s.waitSample} ${s.waitSample === 1 ? 'hold' : 'holds'} in the last 90 days` : 'From placing a hold to its copy being ready'}
        />
        <StatCard
          label="Expired or cancelled"
          value={s ? s.expired + s.cancelled : '…'}
          icon={<BookmarkX className="size-5" />}
          tone="amber"
          hint={s ? `${s.expired} expired, ${s.cancelled} cancelled, ${s.fulfilled} collected` : undefined}
        />
      </section>

      <Card>
        <div className="space-y-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="overflow-x-auto">
            <Tabs value={tab} onChange={(v) => update('status', v === 'READY' ? null : v)} items={TABS.map(({ value, label }) => ({ value, label }))} />
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input
                type="search"
                aria-label="Search reservations"
                placeholder="Book, author, member or card"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className="pl-9"
              />
            </div>
            <Select
              aria-label="Sort reservations"
              value={sort}
              onChange={(e) => update('sort', e.target.value === 'queue' ? null : e.target.value)}
              className="sm:w-52"
            >
              {SORTS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </div>
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <Clock className="size-3.5" /> The first person waiting for a book gets the next copy back. Shelve puts a free copy on the hold shelf for them; it
            never skips the queue.
          </p>
        </div>
        {holds.isLoading && (
          <div className="space-y-2 p-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        )}
        {holds.isError && <EmptyState title="Couldn't load reservations" description={errorMessage(holds.error)} />}
        {holds.data && (
          <>
            <HoldsTable
              holds={holds.data.content}
              showMember
              staffActions
              emptyTitle={debouncedQ ? 'No reservations match this search' : TABS.find((t) => t.value === tab)!.empty}
            />
            <div className="px-4">
              <Pagination page={holds.data.page} totalPages={holds.data.totalPages} totalElements={holds.data.totalElements} onChange={setPage} />
            </div>
          </>
        )}
      </Card>
    </>
  )
}
