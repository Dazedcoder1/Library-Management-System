import { usePreferences } from '../hooks/preferences'
import { useEffect, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowDownUp, BookOpen, Filter, Search, UserRound, X } from 'lucide-react'
import { booksApi, loansApi, usersApi } from '../api/endpoints'
import { errorMessage } from '../api/client'
import { useDebounce } from '../hooks/useDebounce'
import {
  CONDITIONS, DATE_FIELDS, PAGE_SIZES, SORTS, TABS, activeFilterCount, datesProblem, readFilters, toQuery, writeFilters,
  type LoanDates, type ReturnCondition, type TransactionFilters,
} from '../lib/transactionFilters'
import { LoanDetailModal } from './LoanDetailModal'
import { LoansTable } from './LoansTable'
import { ScanButton } from './ScanButton'
import { Pagination } from './Pagination'
import { Button, Card, EmptyState, Field, Input, Select, Skeleton, Tabs } from './ui'

/** A filter that is on, with a button to take it off. */
function Chip({ icon, label, onRemove }: { icon: ReactNode; label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-slate-100 py-1 pl-2.5 pr-1 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
      {icon}
      <span className="truncate">{label}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove filter: ${label}`}
        className="rounded-full p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-800 dark:hover:bg-slate-700 dark:hover:text-white"
      >
        <X className="size-3.5" />
      </button>
    </span>
  )
}

/**
 * Every loan the library has made, with search, filters by date, librarian, member, book and how it came back, sorting
 * and pages. The filters live in the page address, so a filtered list can be bookmarked or sent to a colleague.
 */
export function TransactionHistory() {
  const [params, setParams] = useSearchParams()
  const { prefs } = usePreferences()
  const f = readFilters(params, prefs.circulationTab)
  const [q, setQ] = useState(f.q)
  const debouncedQ = useDebounce(q.trim(), 300)
  const [open, setOpen] = useState<number | null>(null)
  const filterCount = activeFilterCount(f)
  const [showFilters, setShowFilters] = useState(filterCount > 0)
  const problem = datesProblem(f)

  /** Changes some filters. Any change but a page turn goes back to the first page. */
  const update = (patch: Partial<TransactionFilters>) => {
    const next = writeFilters(params, { ...f, page: 0, ...patch })
    next.delete('barcode')
    setParams(next, { replace: true })
  }

  // The search box writes to the address once typing pauses; a change to the address (Back, Clear) updates the box.
  useEffect(() => {
    if (debouncedQ !== f.q.trim()) update({ q: debouncedQ })
  }, [debouncedQ])
  useEffect(() => {
    if (f.q.trim() !== q.trim()) setQ(f.q)
  }, [f.q])

  const query = toQuery(f)
  const loans = useQuery({
    queryKey: ['loans', 'history', query],
    queryFn: ({ signal }) => loansApi.list(query, signal),
    placeholderData: keepPreviousData,
  })
  const librarians = useQuery({ queryKey: ['loans', 'librarians'], queryFn: loansApi.librarians, staleTime: 60_000 })
  const member = useQuery({ queryKey: ['user', f.memberId], queryFn: () => usersApi.get(f.memberId!), enabled: f.memberId !== null })
  const book = useQuery({ queryKey: ['book', f.bookId], queryFn: () => booksApi.get(f.bookId!), enabled: f.bookId !== null })

  const clearAll = () => {
    setQ('')
    update({ q: '', from: '', to: '', dates: 'checkedOut', librarianId: null, condition: null, memberId: null, bookId: null })
  }
  const narrowed = filterCount > 0 || f.q.trim() !== ''
  const librarianName = librarians.data?.find((l) => l.id === f.librarianId)?.fullName

  return (
    <Card className="mt-6">
      <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Transactions</h2>
          <Tabs value={f.tab} onChange={(v) => update({ tab: v })} items={TABS} />
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="flex min-w-0 flex-1 gap-2">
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
            <ScanButton onScan={(code) => setQ(code.trim())} label="Scan a receipt or barcode" />
          </div>
          <div className="relative sm:w-52">
            <ArrowDownUp className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Select aria-label="Sort loans" value={f.sort} onChange={(e) => update({ sort: e.target.value })} className="w-full pl-9">
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </div>
          <Button variant="outline" onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters} aria-controls="transaction-filters">
            <Filter className="size-4" /> Filters{filterCount > 0 ? ` (${filterCount})` : ''}
          </Button>
        </div>

        {showFilters && (
          <div id="transaction-filters" className="grid grid-cols-1 gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-5 dark:bg-slate-800/40">
            <Field label="Dates to filter by">
              {(id) => (
                <Select id={id} value={f.dates} onChange={(e) => update({ dates: e.target.value as LoanDates })}>
                  {DATE_FIELDS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="From" error={problem ?? undefined}>
              {(id) => <Input id={id} type="date" value={f.from} max={f.to || undefined} onChange={(e) => update({ from: e.target.value })} />}
            </Field>
            <Field label="To">
              {(id) => <Input id={id} type="date" value={f.to} min={f.from || undefined} onChange={(e) => update({ to: e.target.value })} />}
            </Field>
            <Field label="Librarian" hint="Issued or checked in by">
              {(id) => (
                <Select
                  id={id}
                  value={f.librarianId ?? ''}
                  onChange={(e) => update({ librarianId: e.target.value === '' ? null : Number(e.target.value) })}
                >
                  <option value="">Anyone</option>
                  {f.librarianId !== null && !librarians.data?.some((l) => l.id === f.librarianId) && (
                    <option value={f.librarianId}>Librarian #{f.librarianId}</option>
                  )}
                  {librarians.data?.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.fullName}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Came back as">
              {(id) => (
                <Select
                  id={id}
                  value={f.condition ?? ''}
                  onChange={(e) => update({ condition: e.target.value === '' ? null : (e.target.value as ReturnCondition) })}
                >
                  <option value="">Any condition</option>
                  {CONDITIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        )}

        {(narrowed || f.memberId !== null || f.bookId !== null) && (
          <div className="flex flex-wrap items-center gap-2">
            {f.memberId !== null && (
              <Chip
                icon={<UserRound className="size-3.5" />}
                label={`Member: ${member.data?.fullName ?? `#${f.memberId}`}`}
                onRemove={() => update({ memberId: null })}
              />
            )}
            {f.bookId !== null && (
              <Chip icon={<BookOpen className="size-3.5" />} label={`Book: ${book.data?.title ?? `#${f.bookId}`}`} onRemove={() => update({ bookId: null })} />
            )}
            {!showFilters && (f.from || f.to) && (
              <Chip
                icon={<Filter className="size-3.5" />}
                label={`${DATE_FIELDS.find((d) => d.value === f.dates)!.label} ${f.from ? `from ${f.from}` : ''}${f.from && f.to ? ' ' : ''}${f.to ? `to ${f.to}` : ''}`}
                onRemove={() => update({ from: '', to: '' })}
              />
            )}
            {!showFilters && f.librarianId !== null && (
              <Chip icon={<Filter className="size-3.5" />} label={`Librarian: ${librarianName ?? `#${f.librarianId}`}`} onRemove={() => update({ librarianId: null })} />
            )}
            {!showFilters && f.condition !== null && (
              <Chip
                icon={<Filter className="size-3.5" />}
                label={`Came back ${CONDITIONS.find((c) => c.value === f.condition)!.label.toLowerCase()}`}
                onRemove={() => update({ condition: null })}
              />
            )}
            {narrowed && (
              <Button variant="ghost" size="sm" onClick={clearAll}>
                Clear filters
              </Button>
            )}
          </div>
        )}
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
          {loans.data.content.length === 0 && narrowed ? (
            <EmptyState
              title="No transactions match these filters"
              description="Try a wider date range, another tab, or clear the filters."
              action={
                <Button variant="outline" size="sm" onClick={clearAll}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <LoansTable
              loans={loans.data.content}
              showMember
              staffActions
              onOpen={(l) => setOpen(l.id)}
              emptyTitle={f.tab === 'OVERDUE' ? 'Nothing overdue. Nice!' : 'No loans here'}
            />
          )}
          <div className="flex flex-col gap-1 px-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1">
              <Pagination page={loans.data.page} totalPages={loans.data.totalPages} totalElements={loans.data.totalElements} onChange={(p) => update({ page: p })} />
            </div>
            <label className="flex items-center gap-2 pb-3 text-xs text-slate-500 sm:pb-0 sm:pl-4 dark:text-slate-400">
              Rows per page
              <Select value={f.size} onChange={(e) => update({ size: Number(e.target.value) })} className="w-20 py-1 text-xs">
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            </label>
          </div>
        </>
      )}
      <LoanDetailModal loanId={open} onClose={() => setOpen(null)} />
    </Card>
  )
}
