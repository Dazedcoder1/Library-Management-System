import type { Hono } from 'hono'
import { badRequest } from '../errors'
import type { AppEnv } from '../http'
import { deps, staff } from '../http'
import { addDays, localDate, startOfDay } from '../time'
import { intParam } from '../validate'
import { activityDto } from './admin'

/** The kinds of activity the staff overview shows, by the filter a librarian picks. Admin-only events stay out. */
export const ACTIVITY_GROUPS: Record<string, string[]> = {
  circulation: ['CHECKOUT', 'RETURN', 'RENEW', 'LOST'],
  reservations: ['HOLD_PLACED', 'HOLD_CANCELLED', 'HOLD_EXPIRED'],
  members: ['REGISTERED', 'MEMBER_CREATED', 'MEMBER_SUSPENDED', 'MEMBER_REACTIVATED'],
  fines: ['FINE_ADDED', 'FINE_PAID', 'FINE_WAIVED'],
  inventory: ['BOOK_ADDED', 'BOOK_IMPORTED', 'BOOK_UPDATED', 'BOOK_DELETED', 'COPIES_ADDED', 'COPY_STATUS', 'COPY_DELETED', 'COVER_UPLOADED', 'IMPORT'],
}
export const OPERATIONAL_ACTIONS = Object.values(ACTIVITY_GROUPS).flat()

const COPY_STATUSES = ['AVAILABLE', 'ON_LOAN', 'ON_HOLD_SHELF', 'DAMAGED', 'LOST', 'WITHDRAWN']
const DATE = /^\d{4}-\d{2}-\d{2}$/
const MAX_DAYS = 366

function readDate(value: string | undefined, name: string): string | null {
  if (value === undefined || value.trim() === '') return null
  const v = value.trim()
  const d = new Date(`${v}T00:00:00Z`)
  // A month or day out of range, like 2026-13-01, is not a date at all.
  if (!DATE.test(v) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) {
    throw badRequest(`Use a date like 2026-01-31 for the ${name} date.`)
  }
  return v
}

/** The dates a chart covers, both ends included. Defaults to the last 30 days; the end never goes past today. */
export function readRange(fromParam: string | undefined, toParam: string | undefined, today: string) {
  let to = readDate(toParam, 'end') ?? today
  if (to > today) to = today
  const from = readDate(fromParam, 'start') ?? addDays(to, -29)
  if (from > to) throw badRequest('The start date must be on or before the end date.')
  const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1
  if (span > MAX_DAYS) throw badRequest('Pick a range of up to one year.')
  return { from, to }
}

/** Every date from one to the other, both included. */
function datesBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  return out
}

/** The first day of the month a date falls in, moved by some months. */
function monthStart(date: string, move: number): string {
  const [y, m] = date.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + move, 1))
  return d.toISOString().slice(0, 10)
}

/** Which slot of sorted boundaries an instant falls in: slot i covers [bounds[i], bounds[i + 1]). */
function slotOf(bounds: number[], t: number): number {
  if (t < bounds[0] || t >= bounds[bounds.length - 1]) return -1
  let lo = 0
  let hi = bounds.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (bounds[mid] <= t) lo = mid
    else hi = mid
  }
  return lo
}

type LoanTimes = { checked_out_at: Date; due_at: Date; returned_at: Date | null; status: string }

/**
 * The day-by-day and month-by-month figures from loan times. Kept apart from the database so that the website's
 * demo, which has no server, can count the same way.
 */
export function loanSeries(loans: LoanTimes[], dayBounds: number[], monthBounds: number[], at: number) {
  const days = dayBounds.slice(0, -1).map(() => ({ checkouts: 0, returns: 0, overdue: 0 }))
  const months = monthBounds.slice(0, -1).map(() => ({ checkouts: 0, returns: 0 }))
  // Overdue at the end of each day, or now for today.
  const ends = dayBounds.slice(1).map((e) => Math.min(e, at))
  for (const l of loans) {
    const out = new Date(l.checked_out_at).getTime()
    const due = new Date(l.due_at).getTime()
    const back = l.returned_at === null ? null : new Date(l.returned_at).getTime()
    const di = slotOf(dayBounds, out)
    if (di >= 0) days[di].checkouts++
    const mi = slotOf(monthBounds, out)
    if (mi >= 0) months[mi].checkouts++
    if (back !== null && l.status === 'RETURNED') {
      const dr = slotOf(dayBounds, back)
      if (dr >= 0) days[dr].returns++
      const mr = slotOf(monthBounds, back)
      if (mr >= 0) months[mr].returns++
    }
    for (let i = 0; i < ends.length; i++) {
      const e = ends[i]
      if (out < e && due < e && (back === null || back >= e)) days[i].overdue++
    }
  }
  return { days, months }
}

export function dashboardRoutes(app: Hono<AppEnv>) {
  app.get('/api/dashboard/analytics', async (c) => {
    staff(c)
    const { db, config, now } = deps(c)
    const zone = config.timeZone
    const at = now()
    const today = localDate(at, zone)
    const { from, to } = readRange(c.req.query('from'), c.req.query('to'), today)
    const rawGenre = (c.req.query('genre') ?? '').trim()
    if (rawGenre.length > 60) throw badRequest('Pick a genre from the list.')
    const genre = rawGenre === '' ? null : rawGenre

    const dates = datesBetween(from, to)
    const dayBounds = [...dates, addDays(to, 1)].map((d) => startOfDay(d, zone).getTime())
    const monthKeys = Array.from({ length: 12 }, (_, i) => monthStart(to, i - 11))
    const monthBounds = [...monthKeys, monthStart(to, 1)].map((d) => startOfDay(d, zone).getTime())
    const start = new Date(dayBounds[0])
    const end = new Date(dayBounds[dayBounds.length - 1])
    const wideStart = new Date(Math.min(dayBounds[0], monthBounds[0]))
    const wideEnd = new Date(Math.max(dayBounds[dayBounds.length - 1], monthBounds[monthBounds.length - 1]))

    // Every loan that was open at some point in either window, for the daily and monthly figures.
    const loans = await db.query<LoanTimes>(
      `select l.checked_out_at, l.due_at, l.returned_at, l.status from loans l
       join copies c on c.id = l.copy_id join books b on b.id = c.book_id
       where ($3::text is null or b.genre = $3) and l.checked_out_at < $2 and (l.returned_at is null or l.returned_at >= $1)`,
      [wideStart, wideEnd, genre])
    const series = loanSeries(loans, dayBounds, monthBounds, at.getTime())

    const holdsPlaced = dates.map(() => 0)
    const holds = await db.query<{ placed_at: Date }>(
      `select h.placed_at from holds h join books b on b.id = h.book_id
       where ($3::text is null or b.genre = $3) and h.placed_at >= $1 and h.placed_at < $2`, [start, end, genre])
    for (const h of holds) {
      const i = slotOf(dayBounds, new Date(h.placed_at).getTime())
      if (i >= 0) holdsPlaced[i]++
    }

    const popular = await db.query(
      `select b.id, b.title, b.authors, b.cover_url, count(*) as loans from loans l join copies c on c.id = l.copy_id
       join books b on b.id = c.book_id
       where ($3::text is null or b.genre = $3) and l.checked_out_at >= $1 and l.checked_out_at < $2
       group by b.id, b.title, b.authors, b.cover_url order by count(*) desc, b.id limit 10`, [start, end, genre])
    const members = await db.query(
      `select u.id, u.full_name, count(*) as loans from loans l join users u on u.id = l.member_id
       join copies c on c.id = l.copy_id join books b on b.id = c.book_id
       where ($3::text is null or b.genre = $3) and l.checked_out_at >= $1 and l.checked_out_at < $2
       group by u.id, u.full_name order by count(*) desc, u.id limit 5`, [start, end, genre])
    const titlesByGenre = await db.query(
      'select genre, count(*) as n from books where genre is not null group by genre')
    const loansByGenre = await db.query(
      `select b.genre, count(*) as n from loans l join copies c on c.id = l.copy_id join books b on b.id = c.book_id
       where b.genre is not null and l.checked_out_at >= $1 and l.checked_out_at < $2 group by b.genre`, [start, end])
    const checkoutsOf = new Map(loansByGenre.map((g) => [g.genre as string, Number(g.n)]))
    const genres = titlesByGenre
      .map((g) => ({ genre: g.genre as string, titles: Number(g.n), checkouts: checkoutsOf.get(g.genre) ?? 0 }))
      .sort((a, b) => b.titles - a.titles || a.genre.localeCompare(b.genre))
    const byStatus = await db.query(
      `select c.status, count(*) as n from copies c join books b on b.id = c.book_id
       where ($1::text is null or b.genre = $1) group by c.status`, [genre])
    const statusCount = new Map(byStatus.map((s) => [s.status as string, Number(s.n)]))
    const demand = await db.query(
      `select b.id, b.title, b.authors, b.cover_url, count(*) as waiting,
         (select count(*) from copies x where x.book_id = b.id and x.status = 'AVAILABLE') as available
       from holds h join books b on b.id = h.book_id
       where h.status = 'WAITING' and ($1::text is null or b.genre = $1)
       group by b.id, b.title, b.authors, b.cover_url order by count(*) desc, b.id limit 5`, [genre])
    const newMembers = await db.query<{ n: number }>(
      "select count(*) as n from users where role = 'MEMBER' and created_at >= $1 and created_at < $2", [start, end])

    const sum = (k: 'checkouts' | 'returns') => series.days.reduce((a, d) => a + d[k], 0)
    return c.json({
      from,
      to,
      genre,
      summary: {
        checkouts: sum('checkouts'),
        returns: sum('returns'),
        holdsPlaced: holdsPlaced.reduce((a, n) => a + n, 0),
        newMembers: Number(newMembers[0]?.n ?? 0),
      },
      days: dates.map((date, i) => ({ date, ...series.days[i], holdsPlaced: holdsPlaced[i] })),
      months: monthKeys.map((d, i) => ({ month: d.slice(0, 7), ...series.months[i] })),
      popularBooks: popular.map((p) => ({ bookId: p.id, title: p.title, authors: p.authors, coverUrl: p.cover_url, loans: Number(p.loans) })),
      activeMembers: members.map((m) => ({ memberId: m.id, name: m.full_name, loans: Number(m.loans) })),
      genres,
      inventory: COPY_STATUSES.map((status) => ({ status, count: statusCount.get(status) ?? 0 })),
      holdDemand: demand.map((d) => ({
        bookId: d.id, title: d.title, authors: d.authors, coverUrl: d.cover_url, waiting: Number(d.waiting), availableCopies: Number(d.available),
      })),
    })
  })

  app.get('/api/dashboard/activity', async (c) => {
    staff(c)
    const { db } = deps(c)
    const group = (c.req.query('category') ?? 'all').trim()
    const actions = group === 'all' ? OPERATIONAL_ACTIONS : Object.hasOwn(ACTIVITY_GROUPS, group) ? ACTIVITY_GROUPS[group] : null
    if (!actions) throw badRequest('Pick one of the activity filters.')
    const limit = Math.min(Math.max(intParam(c.req.query('limit'), 20), 1), 50)
    const rows = await db.query(
      'select * from activities where action = any($1::text[]) order by created_at desc, id desc limit $2', [actions, limit])
    return c.json(rows.map(activityDto))
  })
}
