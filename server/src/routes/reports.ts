import type { Hono } from 'hono'
import type { Db } from '../db'
import { one } from '../db'
import { badRequest, notFoundMsg } from '../errors'
import type { AppEnv } from '../http'
import { deps, staff } from '../http'
import { fromCents, loadSettings, toCents } from '../model'
import { addDays, localDate, startOfDay } from '../time'
import { readRange } from './dashboard'

/**
 * Operational reports for staff: circulation, inventory, members and money, over a date range in the library's own
 * time zone. Every report has the same shape, so the website shows them, prints them and exports their tables to CSV
 * one way. Member reports name members only by library card, never by name or contact details.
 */

export type Group = 'day' | 'week' | 'month'
type Cell = string | number | null
export interface Column { key: string; label: string; kind: 'text' | 'number' | 'money' | 'date' | 'datetime' | 'percent' }
export interface Table { key: string; title: string; note: string | null; columns: Column[]; rows: Record<string, Cell>[] }
export interface Figure { label: string; value: number; kind: 'number' | 'money'; hint: string | null }
export interface Report {
  kind: string
  title: string
  from: string
  to: string
  group: Group
  currency: string
  generatedAt: string
  figures: Figure[]
  tables: Table[]
}

export const REPORT_KINDS = ['circulation', 'inventory', 'members', 'financial'] as const
type Kind = (typeof REPORT_KINDS)[number]
const GROUPS: Group[] = ['day', 'week', 'month']

const col = (key: string, label: string, kind: Column['kind'] = 'text'): Column => ({ key, label, kind })
const fig = (label: string, value: number, kind: Figure['kind'] = 'number', hint: string | null = null): Figure => ({ label, value, kind, hint })
const money = (v: unknown) => fromCents(toCents((v as number | string | null) ?? 0))
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0)

/** The first day of the bucket a date (yyyy-mm-dd) falls in: itself, its week's Monday, or its month's first day. */
export function bucketOf(date: string, group: Group): string {
  if (group === 'day') return date
  if (group === 'month') return `${date.slice(0, 7)}-01`
  const [y, m, d] = date.split('-').map(Number)
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0 is Sunday
  return addDays(date, -((weekday + 6) % 7))
}

/** Every bucket from one date to the other, both included, oldest first. */
export function bucketsBetween(from: string, to: string, group: Group): string[] {
  const out: string[] = []
  for (let d = bucketOf(from, group); d <= to; ) {
    out.push(d)
    if (group === 'day') d = addDays(d, 1)
    else if (group === 'week') d = addDays(d, 7)
    else {
      const [y, m] = d.split('-').map(Number)
      d = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10)
    }
  }
  return out
}

/** Day buckets up to a month, weeks up to about four months, months beyond that. */
export function defaultGroup(from: string, to: string): Group {
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1
  return days <= 31 ? 'day' : days <= 120 ? 'week' : 'month'
}

/** Counts instants into buckets, by the library's calendar. */
function tally(buckets: string[], group: Group, zone: string, times: (Date | string)[]): Map<string, number> {
  const counts = new Map(buckets.map((b) => [b, 0]))
  for (const t of times) {
    const key = bucketOf(localDate(new Date(t), zone), group)
    if (counts.has(key)) counts.set(key, counts.get(key)! + 1)
  }
  return counts
}

/** Sums amounts (in hundredths) into buckets, by the library's calendar. */
function tallyMoney(buckets: string[], group: Group, zone: string, rows: { at: Date | string; cents: number }[]): Map<string, number> {
  const sums = new Map(buckets.map((b) => [b, 0]))
  for (const r of rows) {
    const key = bucketOf(localDate(new Date(r.at), zone), group)
    if (sums.has(key)) sums.set(key, sums.get(key)! + r.cents)
  }
  return sums
}

interface Ctx { db: Db; zone: string; from: string; to: string; group: Group; start: Date; end: Date; now: Date; buckets: string[] }

async function circulation(x: Ctx): Promise<Pick<Report, 'title' | 'figures' | 'tables'>> {
  const { db, start, end, now } = x
  const outs = await db.query<{ at: Date }>('select checked_out_at as at from loans where checked_out_at >= $1 and checked_out_at < $2', [start, end])
  const backs = await db.query<{ at: Date }>("select returned_at as at from loans where status = 'RETURNED' and returned_at >= $1 and returned_at < $2", [start, end])
  const renews = await db.query<{ at: Date }>('select renewed_at as at from loan_renewals where renewed_at >= $1 and renewed_at < $2', [start, end])
  const lost = await one(db, "select count(*) as n from loans where status = 'LOST' and returned_at >= $1 and returned_at < $2", [start, end])
  const late = await one(db, "select count(*) as n from loans where status = 'RETURNED' and returned_at >= $1 and returned_at < $2 and returned_at > due_at", [start, end])
  const borrowers = await one(db, 'select count(distinct member_id) as n from loans where checked_out_at >= $1 and checked_out_at < $2', [start, end])
  const overdue = await db.query(
    `select l.id, l.checked_out_at, l.due_at, b.title, c.barcode, u.card_number, u.full_name
     from loans l join copies c on c.id = l.copy_id join books b on b.id = c.book_id join users u on u.id = l.member_id
     where l.status = 'ACTIVE' and l.due_at < $1 order by l.due_at, l.id limit 500`, [now])
  const top = await db.query(
    `select b.id, b.title, b.authors, count(*) as n
     from loans l join copies c on c.id = l.copy_id join books b on b.id = c.book_id
     where l.checked_out_at >= $1 and l.checked_out_at < $2
     group by b.id, b.title, b.authors order by n desc, lower(b.title) limit 20`, [start, end])

  const o = tally(x.buckets, x.group, x.zone, outs.map((r) => r.at))
  const b = tally(x.buckets, x.group, x.zone, backs.map((r) => r.at))
  const r = tally(x.buckets, x.group, x.zone, renews.map((v) => v.at))
  const dayMs = 86_400_000
  return {
    title: 'Circulation',
    figures: [
      fig('Checkouts', outs.length),
      fig('Returns', backs.length, 'number', `${Number(late!.n)} came back late`),
      fig('Renewals', renews.length),
      fig('Overdue now', overdue.length, 'number', 'Books out past their due date today'),
      fig('Marked lost', Number(lost!.n)),
      fig('Borrowers', Number(borrowers!.n), 'number', 'Members who took out at least one book'),
    ],
    tables: [
      {
        key: 'activity',
        title: `Circulation by ${x.group}`,
        note: null,
        columns: [col('period', x.group === 'month' ? 'Month' : x.group === 'week' ? 'Week of' : 'Day', 'date'), col('checkouts', 'Checkouts', 'number'), col('returns', 'Returns', 'number'), col('renewals', 'Renewals', 'number')],
        rows: x.buckets.map((k) => ({ period: k, checkouts: o.get(k)!, returns: b.get(k)!, renewals: r.get(k)! })),
      },
      {
        key: 'mostBorrowed',
        title: 'Most borrowed books',
        note: 'The 20 titles taken out most in this period.',
        columns: [col('title', 'Book'), col('authors', 'Author'), col('checkouts', 'Checkouts', 'number')],
        rows: top.map((t) => ({ title: t.title, authors: t.authors, checkouts: Number(t.n) })),
      },
      {
        key: 'overdue',
        title: 'Overdue loans now',
        note: 'Every book out past its due date, oldest due first. Not limited to the period.',
        columns: [col('title', 'Book'), col('barcode', 'Copy'), col('card', 'Library card'), col('member', 'Member'), col('dueAt', 'Due', 'date'), col('daysLate', 'Days late', 'number')],
        rows: overdue.map((l) => ({
          title: l.title, barcode: l.barcode, card: l.card_number, member: l.full_name, dueAt: new Date(l.due_at).toISOString(),
          daysLate: Math.max(1, Math.ceil((now.getTime() - new Date(l.due_at).getTime()) / dayMs)),
        })),
      },
    ],
  }
}

const COPY_STATES = ['AVAILABLE', 'ON_LOAN', 'ON_HOLD_SHELF', 'DAMAGED', 'LOST', 'WITHDRAWN'] as const
const STATE_LABEL: Record<string, string> = {
  AVAILABLE: 'On the shelf', ON_LOAN: 'On loan', ON_HOLD_SHELF: 'On the hold shelf', DAMAGED: 'Damaged', LOST: 'Lost', WITHDRAWN: 'Withdrawn',
}
const CONDITIONS = ['NEW', 'GOOD', 'FAIR', 'POOR'] as const

async function inventory(x: Ctx): Promise<Pick<Report, 'title' | 'figures' | 'tables'>> {
  const { db, start, end } = x
  const titles = await one(db, 'select count(*) as n, count(*) filter (where exists (select 1 from copies c where c.book_id = b.id)) as held from books b')
  const states = await db.query<{ status: string; n: string }>('select status, count(*) as n from copies group by status')
  const conds = await db.query<{ condition: string; n: string }>("select condition, count(*) as n from copies where status not in ('LOST', 'WITHDRAWN') group by condition")
  const added = await db.query<{ at: Date }>('select acquired_at as at from copies where acquired_at >= $1 and acquired_at < $2', [start, end])
  const newTitles = await db.query<{ at: Date }>('select created_at as at from books where created_at >= $1 and created_at < $2', [start, end])
  const quiet = await db.query(
    `select b.id, b.title, b.authors, count(c.id) as copies,
       (select max(l.checked_out_at) from loans l join copies c2 on c2.id = l.copy_id where c2.book_id = b.id) as last_out
     from books b join copies c on c.book_id = b.id and c.status not in ('LOST', 'WITHDRAWN')
     where not exists (select 1 from loans l join copies c3 on c3.id = l.copy_id
                       where c3.book_id = b.id and l.checked_out_at >= $1 and l.checked_out_at < $2)
     group by b.id, b.title, b.authors
     order by last_out nulls first, lower(b.title) limit 50`, [start, end])

  const count = new Map(states.map((s) => [s.status, Number(s.n)]))
  const totalCopies = [...count.values()].reduce((a, n) => a + n, 0)
  const inStock = totalCopies - (count.get('LOST') ?? 0) - (count.get('WITHDRAWN') ?? 0)
  const condCount = new Map(conds.map((c) => [c.condition, Number(c.n)]))
  const a = tally(x.buckets, x.group, x.zone, added.map((r) => r.at))
  const t = tally(x.buckets, x.group, x.zone, newTitles.map((r) => r.at))
  return {
    title: 'Inventory',
    figures: [
      fig('Titles', Number(titles!.n), 'number', `${Number(titles!.held)} with physical copies`),
      fig('Physical copies', inStock, 'number', 'Not counting lost or withdrawn copies'),
      fig('On the shelf', count.get('AVAILABLE') ?? 0, 'number', `${pct(count.get('AVAILABLE') ?? 0, inStock)}% of copies`),
      fig('Damaged', count.get('DAMAGED') ?? 0),
      fig('Lost', count.get('LOST') ?? 0),
      fig('Copies added', added.length, 'number', `${newTitles.length} new titles in this period`),
    ],
    tables: [
      {
        key: 'availability',
        title: 'Copies by status',
        note: 'Every physical copy as it stands now.',
        columns: [col('status', 'Status'), col('copies', 'Copies', 'number'), col('share', 'Share', 'percent')],
        rows: COPY_STATES.map((s) => ({ status: STATE_LABEL[s], copies: count.get(s) ?? 0, share: pct(count.get(s) ?? 0, totalCopies) })),
      },
      {
        key: 'condition',
        title: 'Copies by condition',
        note: 'Copies still in the collection, not lost or withdrawn.',
        columns: [col('condition', 'Condition'), col('copies', 'Copies', 'number')],
        rows: CONDITIONS.map((c) => ({ condition: c.charAt(0) + c.slice(1).toLowerCase(), copies: condCount.get(c) ?? 0 })),
      },
      {
        key: 'growth',
        title: `Collection growth by ${x.group}`,
        note: null,
        columns: [col('period', x.group === 'month' ? 'Month' : x.group === 'week' ? 'Week of' : 'Day', 'date'), col('copies', 'Copies added', 'number'), col('titles', 'Titles added', 'number')],
        rows: x.buckets.map((k) => ({ period: k, copies: a.get(k)!, titles: t.get(k)! })),
      },
      {
        key: 'lowCirculation',
        title: 'Not borrowed in this period',
        note: 'Up to 50 titles with copies on hand that nobody took out, longest unborrowed first.',
        columns: [col('title', 'Book'), col('authors', 'Author'), col('copies', 'Copies', 'number'), col('lastBorrowed', 'Last borrowed', 'date')],
        rows: quiet.map((q) => ({ title: q.title, authors: q.authors, copies: Number(q.copies), lastBorrowed: q.last_out ? new Date(q.last_out).toISOString() : null })),
      },
    ],
  }
}

/** How late returned books came back, in bands, so patterns show without naming anyone. */
const LATE_BANDS: [string, number, number][] = [
  ['1 to 3 days', 1, 3],
  ['4 to 7 days', 4, 7],
  ['8 to 14 days', 8, 14],
  ['15 to 30 days', 15, 30],
  ['More than 30 days', 31, Infinity],
]

async function members(x: Ctx): Promise<Pick<Report, 'title' | 'figures' | 'tables'>> {
  const { db, start, end, now } = x
  const all = await one(db, `select count(*) as n,
      count(*) filter (where status = 'ACTIVE') as active,
      count(*) filter (where status <> 'ACTIVE') as suspended
    from users where role = 'MEMBER'`)
  const joined = await db.query<{ at: Date }>("select created_at as at from users where role = 'MEMBER' and created_at >= $1 and created_at < $2", [start, end])
  const borrowers = await one(db, 'select count(distinct member_id) as n from loans where checked_out_at >= $1 and checked_out_at < $2', [start, end])
  const overdueMembers = await one(db, "select count(distinct member_id) as n from loans where status = 'ACTIVE' and due_at < $1", [now])
  const busy = await db.query(
    `select u.card_number, count(*) as n
     from loans l join users u on u.id = l.member_id
     where l.checked_out_at >= $1 and l.checked_out_at < $2
     group by u.id, u.card_number order by n desc, u.card_number limit 20`, [start, end])
  const late = await db.query<{ out: Date; due: Date; back: Date }>(
    "select checked_out_at as out, due_at as due, returned_at as back from loans where status = 'RETURNED' and returned_at >= $1 and returned_at < $2 and returned_at > due_at",
    [start, end])

  const j = tally(x.buckets, x.group, x.zone, joined.map((r) => r.at))
  const bands = LATE_BANDS.map(([label]) => ({ band: label, returns: 0 }))
  for (const l of late) {
    const days = Math.max(1, Math.ceil((new Date(l.back).getTime() - new Date(l.due).getTime()) / 86_400_000))
    const i = LATE_BANDS.findIndex(([, lo, hi]) => days >= lo && days <= hi)
    bands[i].returns++
  }
  return {
    title: 'Members',
    figures: [
      fig('Members', Number(all!.n), 'number', `${Number(all!.active)} active, ${Number(all!.suspended)} suspended`),
      fig('New members', joined.length, 'number', 'Joined in this period'),
      fig('Borrowed in this period', Number(borrowers!.n), 'number', `${pct(Number(borrowers!.n), Number(all!.n))}% of members`),
      fig('With overdue books now', Number(overdueMembers!.n)),
    ],
    tables: [
      {
        key: 'registrations',
        title: `New members by ${x.group}`,
        note: null,
        columns: [col('period', x.group === 'month' ? 'Month' : x.group === 'week' ? 'Week of' : 'Day', 'date'), col('joined', 'Joined', 'number')],
        rows: x.buckets.map((k) => ({ period: k, joined: j.get(k)! })),
      },
      {
        key: 'status',
        title: 'Membership status',
        note: 'Every member account as it stands now.',
        columns: [col('status', 'Status'), col('members', 'Members', 'number'), col('share', 'Share', 'percent')],
        rows: [
          { status: 'Active', members: Number(all!.active), share: pct(Number(all!.active), Number(all!.n)) },
          { status: 'Suspended', members: Number(all!.suspended), share: pct(Number(all!.suspended), Number(all!.n)) },
        ],
      },
      {
        key: 'mostActive',
        title: 'Most active borrowers',
        note: 'The 20 members who took out most books in this period, by library card only.',
        columns: [col('card', 'Library card'), col('checkouts', 'Checkouts', 'number')],
        rows: busy.map((b) => ({ card: b.card_number, checkouts: Number(b.n) })),
      },
      {
        key: 'lateReturns',
        title: 'Late returns by how late',
        note: 'Books returned late in this period, grouped by days past the due date. No one is named.',
        columns: [col('band', 'Days late'), col('returns', 'Returns', 'number')],
        rows: bands,
      },
    ],
  }
}

const REASON_LABEL: Record<string, string> = { OVERDUE: 'Late fees', LOST: 'Lost items', DAMAGE: 'Damage', OTHER: 'Other charges' }
const METHOD_LABEL: Record<string, string> = { CASH: 'Cash', CARD: 'Card', TRANSFER: 'Bank or UPI transfer', OTHER: 'Other' }

async function financial(x: Ctx): Promise<Pick<Report, 'title' | 'figures' | 'tables'>> {
  const { db, start, end } = x
  const charges = await db.query<{ at: Date; amount: string }>('select created_at as at, amount from fines where created_at >= $1 and created_at < $2', [start, end])
  const payments = await db.query(
    `select p.id, p.paid_at, p.amount, p.method, u.card_number, r.full_name as received_by
     from fine_payments p join users u on u.id = p.member_id left join users r on r.id = p.received_by
     where p.paid_at >= $1 and p.paid_at < $2 order by p.paid_at desc, p.id desc`, [start, end])
  // Fines paid before payments were recorded one by one count as one payment of the whole amount.
  const legacy = await db.query<{ at: Date; amount: string }>(
    "select resolved_at as at, amount from fines where status = 'PAID' and paid_amount = 0 and resolved_at >= $1 and resolved_at < $2", [start, end])
  const waived = await db.query<{ at: Date; left: string }>(
    "select resolved_at as at, amount - paid_amount as left from fines where status = 'WAIVED' and resolved_at >= $1 and resolved_at < $2", [start, end])
  const owed = await db.query<{ reason: string; n: string; total: string }>(
    "select reason, count(*) as n, coalesce(sum(amount - paid_amount), 0) as total from fines where status = 'UNPAID' group by reason")

  const cents = (v: unknown) => toCents((v as string | number | null) ?? 0)
  const c = tallyMoney(x.buckets, x.group, x.zone, charges.map((r) => ({ at: r.at, cents: cents(r.amount) })))
  const p = tallyMoney(x.buckets, x.group, x.zone, [
    ...payments.map((r) => ({ at: r.paid_at as Date, cents: cents(r.amount) })),
    ...legacy.map((r) => ({ at: r.at, cents: cents(r.amount) })),
  ])
  const w = tallyMoney(x.buckets, x.group, x.zone, waived.map((r) => ({ at: r.at, cents: cents(r.left) })))
  const sum = (m: Map<string, number>) => [...m.values()].reduce((a, n) => a + n, 0)
  const owedTotal = owed.reduce((a, r) => a + cents(r.total), 0)
  const byReason = new Map(owed.map((r) => [r.reason, r]))
  const byMethod = new Map<string, { n: number; cents: number }>()
  for (const r of payments) {
    const m = byMethod.get(r.method) ?? { n: 0, cents: 0 }
    byMethod.set(r.method, { n: m.n + 1, cents: m.cents + cents(r.amount) })
  }
  return {
    title: 'Fines and payments',
    figures: [
      fig('Charged', fromCents(sum(c)), 'money', `${charges.length} ${charges.length === 1 ? 'charge' : 'charges'}`),
      fig('Collected', fromCents(sum(p)), 'money', `${payments.length + legacy.length} ${payments.length + legacy.length === 1 ? 'payment' : 'payments'}`),
      fig('Waived', fromCents(sum(w)), 'money', `${waived.length} ${waived.length === 1 ? 'fine' : 'fines'}`),
      fig('Owed now', fromCents(owedTotal), 'money', 'Not limited to the period'),
    ],
    tables: [
      {
        key: 'collection',
        title: `Charged, collected and waived by ${x.group}`,
        note: null,
        columns: [col('period', x.group === 'month' ? 'Month' : x.group === 'week' ? 'Week of' : 'Day', 'date'), col('charged', 'Charged', 'money'), col('collected', 'Collected', 'money'), col('waived', 'Waived', 'money')],
        rows: x.buckets.map((k) => ({ period: k, charged: fromCents(c.get(k)!), collected: fromCents(p.get(k)!), waived: fromCents(w.get(k)!) })),
      },
      {
        key: 'outstanding',
        title: 'Owed now by reason',
        note: 'What members still owe today, whatever the period.',
        columns: [col('reason', 'Reason'), col('fines', 'Fines', 'number'), col('owed', 'Owed', 'money')],
        rows: Object.keys(REASON_LABEL).map((k) => ({ reason: REASON_LABEL[k], fines: Number(byReason.get(k)?.n ?? 0), owed: money(byReason.get(k)?.total ?? 0) })),
      },
      {
        key: 'methods',
        title: 'Payments by method',
        note: null,
        columns: [col('method', 'Paid by'), col('payments', 'Payments', 'number'), col('amount', 'Amount', 'money')],
        rows: Object.keys(METHOD_LABEL).map((k) => ({ method: METHOD_LABEL[k], payments: byMethod.get(k)?.n ?? 0, amount: fromCents(byMethod.get(k)?.cents ?? 0) })),
      },
      {
        key: 'payments',
        title: 'Payment history',
        note: 'Every payment taken in this period, newest first, by library card.',
        columns: [col('receipt', 'Receipt'), col('paidAt', 'Paid', 'datetime'), col('card', 'Library card'), col('amount', 'Amount', 'money'), col('method', 'Paid by'), col('receivedBy', 'Taken by')],
        rows: payments.map((r) => ({
          receipt: `RCPT-${String(r.id).padStart(6, '0')}`, paidAt: new Date(r.paid_at).toISOString(), card: r.card_number,
          amount: money(r.amount), method: METHOD_LABEL[r.method] ?? r.method, receivedBy: r.received_by ?? 'Library staff',
        })),
      },
    ],
  }
}

const BUILDERS: Record<Kind, (x: Ctx) => Promise<Pick<Report, 'title' | 'figures' | 'tables'>>> = { circulation, inventory, members, financial }

/** One spreadsheet cell. Text that a spreadsheet would run as a formula is made plain by a leading apostrophe. */
export function csvCell(v: Cell): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') return String(v)
  let s = v
  if (s !== '' && '=+-@\t\r'.includes(s[0])) s = "'" + s
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function tableCsv(t: Table): string {
  const lines = [t.columns.map((c) => csvCell(c.label)).join(',')]
  for (const r of t.rows) lines.push(t.columns.map((c) => csvCell(r[c.key] ?? null)).join(','))
  return '\ufeff' + lines.join('\r\n') + '\r\n'
}

export function reportRoutes(app: Hono<AppEnv>) {
  app.get('/api/reports/:kind', async (c) => {
    staff(c)
    const kind = c.req.param('kind') as Kind
    if (!(REPORT_KINDS as readonly string[]).includes(kind)) throw notFoundMsg('There is no such report.')
    const { db, config, now } = deps(c)
    const zone = config.timeZone
    const at = now()
    const { from, to } = readRange(c.req.query('from'), c.req.query('to'), localDate(at, zone))
    const g = c.req.query('group') || defaultGroup(from, to)
    if (!GROUPS.includes(g as Group)) throw badRequest('Group by day, week or month.')
    const group = g as Group
    const x: Ctx = {
      db, zone, from, to, group, now: at, start: startOfDay(from, zone), end: startOfDay(addDays(to, 1), zone), buckets: bucketsBetween(from, to, group),
    }
    const body = await BUILDERS[kind](x)
    const s = await loadSettings(db)
    const report: Report = { kind, from, to, group, currency: s.currency, generatedAt: at.toISOString(), ...body }

    const format = c.req.query('format')
    if (format === undefined || format === '' || format === 'json') return c.json(report)
    if (format !== 'csv') throw badRequest('Ask for json or csv.')
    const key = c.req.query('table') ?? report.tables[0].key
    const table = report.tables.find((t) => t.key === key)
    if (!table) throw badRequest(`Pick one of the report's tables: ${report.tables.map((t) => t.key).join(', ')}.`)
    return c.body(tableCsv(table), 200, {
      'Content-Type': 'text/csv;charset=UTF-8',
      'Content-Disposition': `attachment; filename="${kind}-${table.key}-${from}-to-${to}.csv"`,
    })
  })
}
