/**
 * The transaction history's filters, kept in the page address so a filtered list can be bookmarked, shared with a
 * colleague, or reopened with the browser's Back button. Everything here is plain data in and out, so it is easy to test.
 */
import type { LoanFilter, LoanSort } from '../api/endpoints'
import { shiftDay } from './dateRange'

export type LoanDates = 'checkedOut' | 'due' | 'returned'
export type ReturnCondition = 'GOOD' | 'DAMAGED' | 'LOST'

export const TABS: { value: LoanFilter; label: string }[] = [
  { value: 'ACTIVE', label: 'On loan' },
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'RETURNED', label: 'Returned' },
  { value: 'LOST', label: 'Lost' },
  { value: 'ALL', label: 'All' },
]

export const SORTS: { value: string; label: string; sort?: LoanSort; dir?: 'asc' | 'desc' }[] = [
  { value: '', label: 'Default order' },
  { value: 'checkedOut-desc', label: 'Newest issued', sort: 'checkedOut', dir: 'desc' },
  { value: 'checkedOut-asc', label: 'Oldest issued', sort: 'checkedOut', dir: 'asc' },
  { value: 'due-asc', label: 'Due soonest', sort: 'due', dir: 'asc' },
  { value: 'due-desc', label: 'Due latest', sort: 'due', dir: 'desc' },
  { value: 'returned-desc', label: 'Latest returned', sort: 'returned', dir: 'desc' },
  { value: 'returned-asc', label: 'Earliest returned', sort: 'returned', dir: 'asc' },
  { value: 'title-asc', label: 'Title A to Z', sort: 'title', dir: 'asc' },
  { value: 'title-desc', label: 'Title Z to A', sort: 'title', dir: 'desc' },
  { value: 'member-asc', label: 'Member A to Z', sort: 'member', dir: 'asc' },
  { value: 'member-desc', label: 'Member Z to A', sort: 'member', dir: 'desc' },
]

export const DATE_FIELDS: { value: LoanDates; label: string }[] = [
  { value: 'checkedOut', label: 'Issued' },
  { value: 'due', label: 'Due' },
  { value: 'returned', label: 'Returned' },
]

export const CONDITIONS: { value: ReturnCondition; label: string }[] = [
  { value: 'GOOD', label: 'Good' },
  { value: 'DAMAGED', label: 'Damaged' },
  { value: 'LOST', label: 'Lost' },
]

export const PAGE_SIZES = [10, 20, 50, 100]
export const DEFAULT_SIZE = 20

export interface TransactionFilters {
  tab: LoanFilter
  q: string
  sort: string
  dates: LoanDates
  /** YYYY-MM-DD days in the browser's own calendar; empty when not set. */
  from: string
  to: string
  librarianId: number | null
  condition: ReturnCondition | null
  memberId: number | null
  bookId: number | null
  page: number
  size: number
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

function id(v: string | null): number | null {
  return v !== null && /^\d{1,12}$/.test(v) ? Number(v) : null
}

/** Reads the filters from the page address, ignoring anything that isn't a value the page offers. */
export function readFilters(params: URLSearchParams, defaultTab: LoanFilter = 'ACTIVE'): TransactionFilters {
  const pick = <T extends string>(v: string | null, options: { value: T }[], fallback: T) => options.find((o) => o.value === v)?.value ?? fallback
  const size = Number(params.get('size'))
  const page = Number(params.get('page'))
  const day = (v: string | null) => (v !== null && DAY.test(v) ? v : '')
  const condition = CONDITIONS.find((c) => c.value === params.get('condition'))?.value ?? null
  return {
    tab: pick(params.get('tab'), TABS, defaultTab),
    q: params.get('q') ?? '',
    sort: pick(params.get('sort'), SORTS, ''),
    dates: pick(params.get('dates'), DATE_FIELDS, 'checkedOut'),
    from: day(params.get('from')),
    to: day(params.get('to')),
    librarianId: id(params.get('librarian')),
    condition,
    memberId: id(params.get('member')),
    bookId: id(params.get('book')),
    // Pages are counted from 1 in the address, as people read them, and from 0 by the server.
    page: Number.isInteger(page) && page > 1 ? page - 1 : 0,
    size: PAGE_SIZES.includes(size) ? size : DEFAULT_SIZE,
  }
}

/** The filter part of the page address, leaving every other part of it (like the desk's barcode) alone. */
export function writeFilters(params: URLSearchParams, f: TransactionFilters): URLSearchParams {
  const next = new URLSearchParams(params)
  const set = (key: string, value: string | number | null, unset: string | number | null = null) => {
    if (value === null || value === '' || value === unset) next.delete(key)
    else next.set(key, String(value))
  }
  next.set('tab', f.tab)
  set('q', f.q.trim())
  set('sort', f.sort)
  set('dates', f.dates, 'checkedOut')
  set('from', f.from)
  set('to', f.to)
  set('librarian', f.librarianId)
  set('condition', f.condition)
  set('member', f.memberId)
  set('book', f.bookId)
  set('page', f.page > 0 ? f.page + 1 : null)
  set('size', f.size, DEFAULT_SIZE)
  return next
}

/** How many filters beyond the tab and search box are narrowing the list. */
export function activeFilterCount(f: TransactionFilters): number {
  return [f.from || f.to, f.librarianId !== null, f.condition !== null, f.memberId !== null, f.bookId !== null].filter(Boolean).length
}

/** A message when the date range can't be asked for, or null when it can. */
export function datesProblem(f: Pick<TransactionFilters, 'from' | 'to'>): string | null {
  if (f.from && f.to && f.from > f.to) return 'The start date must be on or before the end date.'
  return null
}

/** The start of a day in the browser's own calendar, as an exact instant the server can compare against. */
function startOf(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).toISOString()
}

/** The query the server's transaction list takes for these filters. The end date counts the whole of that day. */
export function toQuery(f: TransactionFilters) {
  const sort = SORTS.find((s) => s.value === f.sort) ?? SORTS[0]
  const dated = (f.from || f.to) && !datesProblem(f)
  return {
    status: f.tab,
    q: f.q.trim() || undefined,
    page: f.page,
    size: f.size,
    sort: sort.sort,
    dir: sort.dir,
    dates: dated ? f.dates : undefined,
    from: dated && f.from ? startOf(f.from) : undefined,
    to: dated && f.to ? startOf(shiftDay(f.to, 1)) : undefined,
    librarianId: f.librarianId ?? undefined,
    condition: f.condition ?? undefined,
    memberId: f.memberId ?? undefined,
    bookId: f.bookId ?? undefined,
  }
}
