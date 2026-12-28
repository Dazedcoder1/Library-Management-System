import type { Db, Row } from './db'
import { one, count } from './db'
import type { User } from './context'
import { conflict, notFound } from './errors'
import { plusDays } from './time'

// ---- settings ----

export interface Settings {
  libraryName: string
  currency: string
  loanDays: number
  renewalDays: number
  maxRenewals: number
  maxActiveLoans: number
  /** Money is kept in hundredths (paise or cents) so sums stay exact. */
  finePerDay: number
  maxFinePerLoan: number
  lostItemFee: number
  holdPickupDays: number
  fineBlockThreshold: number
  announcement: string | null
  allowRegistration: boolean
  readerEnabled: boolean
}

export const toCents = (amount: number | string) => Math.round(Number(amount) * 100)
export const fromCents = (cents: number) => Math.round(cents) / 100
export const money = (cents: number) => (cents / 100).toFixed(2)

export async function loadSettings(db: Db): Promise<Settings> {
  const s = await one(db, 'select * from library_settings where id = 1')
  if (!s) throw new Error('library_settings row is missing')
  return {
    libraryName: s.library_name,
    currency: s.currency,
    loanDays: s.loan_days,
    renewalDays: s.renewal_days,
    maxRenewals: s.max_renewals,
    maxActiveLoans: s.max_active_loans,
    finePerDay: toCents(s.fine_per_day),
    maxFinePerLoan: toCents(s.max_fine_per_loan),
    lostItemFee: toCents(s.lost_item_fee),
    holdPickupDays: s.hold_pickup_days,
    fineBlockThreshold: toCents(s.fine_block_threshold),
    announcement: s.announcement,
    allowRegistration: s.allow_registration,
    readerEnabled: s.reader_enabled,
  }
}

export function settingsDto(s: Settings) {
  return {
    libraryName: s.libraryName,
    currency: s.currency,
    loanDays: s.loanDays,
    renewalDays: s.renewalDays,
    maxRenewals: s.maxRenewals,
    maxActiveLoans: s.maxActiveLoans,
    finePerDay: fromCents(s.finePerDay),
    maxFinePerLoan: fromCents(s.maxFinePerLoan),
    lostItemFee: fromCents(s.lostItemFee),
    holdPickupDays: s.holdPickupDays,
    fineBlockThreshold: fromCents(s.fineBlockThreshold),
    announcement: s.announcement,
    allowRegistration: s.allowRegistration,
    readerEnabled: s.readerEnabled,
  }
}

// ---- audit trail and notifications ----

export function truncate(s: string, max: number) {
  return s.length <= max ? s : s.slice(0, max - 1) + '…'
}

/** Adds a line to the audit trail. Details read as a phrase after the actor's name. */
/** What an activity is about, for a link from the staff overview. */
export type About = { type: 'BOOK' | 'MEMBER'; id: number }

export async function record(db: Db, actor: User | null, action: string, details: string, now: Date, about?: About) {
  await db.query(
    `insert into activities (actor_id, actor_name, action, details, created_at, entity_type, entity_id)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [actor?.id ?? null, actor?.full_name ?? 'System', action, truncate(details, 500), now, about?.type ?? null, about?.id ?? null],
  )
}

export async function notify(db: Db, userId: number, type: string, title: string, message: string, link: string | null, now: Date) {
  await db.query(
    'insert into notifications (user_id, type, title, message, link, created_at) values ($1, $2, $3, $4, $5, $6)',
    [userId, type, truncate(title, 160), truncate(message, 500), link, now],
  )
}

/** What staff are alerted about. Members never get these. */
export const STAFF_ALERTS = [
  'STAFF_OVERDUE', 'STAFF_HOLD_REQUEST', 'STAFF_AWAITING', 'STAFF_EXPIRING', 'STAFF_INVENTORY',
  'STAFF_DAMAGED', 'STAFF_LOST', 'STAFF_PAYMENT', 'STAFF_ANNOUNCE',
] as const
export type StaffAlert = (typeof STAFF_ALERTS)[number]

/** Kinds of alert a staff member can turn off. Announcements from an admin always arrive. */
export const MUTABLE_ALERTS = STAFF_ALERTS.filter((a) => a !== 'STAFF_ANNOUNCE')

/**
 * Sends one alert to every active librarian and admin who hasn't turned that kind off, except `except` (usually whoever did the thing). The key makes
 * it safe to send again: anyone who already has an alert with that key is skipped.
 */
export async function alertStaff(db: Db, type: StaffAlert, title: string, message: string, link: string | null,
  key: string, now: Date, except: number | null = null) {
  await db.query(
    `insert into notifications (user_id, type, title, message, link, created_at, dedupe_key)
     select id, $1, $2, $3, $4, $5, $6 from users
     where role in ('LIBRARIAN', 'ADMIN') and status = 'ACTIVE' and ($7::bigint is null or id <> $7)
       and not exists (select 1 from staff_preferences p where p.user_id = users.id and p.prefs like '%"' || $1 || '"%')
     on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing`,
    [type, truncate(title, 160), truncate(message, 500), link, now, truncate(key, 160), except],
  )
}

// ---- fines ----

const MINUTE = 60_000

/** Every started day past the due time counts as a day late. */
export function daysOverdue(dueAt: Date, at: Date | null): number {
  if (!at || at.getTime() <= dueAt.getTime()) return 0
  const minutes = Math.floor((at.getTime() - dueAt.getTime()) / MINUTE)
  return Math.max(1, Math.floor((minutes + 1439) / 1440))
}

/** The late fee in hundredths: the daily rate for every day late, up to the per-loan cap. */
export function overdueFine(s: Settings, dueAt: Date, at: Date): number {
  const days = daysOverdue(dueAt, at)
  if (days === 0) return 0
  let amount = s.finePerDay * days
  if (s.maxFinePerLoan > 0 && amount > s.maxFinePerLoan) amount = s.maxFinePerLoan
  return amount
}

export async function unpaidTotal(db: Db, memberId: number): Promise<number> {
  const r = await one<{ total: number }>(db,
    "select coalesce(sum(amount - paid_amount), 0) as total from fines where member_id = $1 and status = 'UNPAID'", [memberId])
  return toCents(r?.total ?? 0)
}

/** Why a member with this status and these unpaid fines (in cents) may not borrow, renew or reserve, or null when they may. */
export function memberBlock(name: string, status: string, unpaidCents: number, s: Settings): string | null {
  if (status !== 'ACTIVE') return `${name}'s account is suspended.`
  if (s.fineBlockThreshold > 0 && unpaidCents >= s.fineBlockThreshold) {
    return `${name} has ${money(unpaidCents)} ${s.currency} in unpaid fines. Fines need to be paid before borrowing.`
  }
  return null
}

/** Why the member may not borrow, renew or reserve right now, or null when they may. */
export async function borrowProblem(db: Db, member: { id: number; full_name: string; status: string }, s: Settings): Promise<string | null> {
  if (member.status !== 'ACTIVE') return memberBlock(member.full_name, member.status, 0, s)
  return memberBlock(member.full_name, member.status, await unpaidTotal(db, member.id), s)
}

/** Throws when the member may not borrow, renew or reserve right now. */
export async function checkCanBorrow(db: Db, member: { id: number; full_name: string; status: string }, s: Settings) {
  const problem = await borrowProblem(db, member, s)
  if (problem !== null) throw conflict(problem)
}

// ---- users ----

export const USER_SELECT = (nowParam: string) => `
  select u.*,
    (select count(*) from loans l where l.member_id = u.id and l.status = 'ACTIVE') as active_loans,
    (select count(*) from loans l where l.member_id = u.id and l.status = 'ACTIVE' and l.due_at < ${nowParam}) as overdue_loans,
    (select coalesce(sum(f.amount - f.paid_amount), 0) from fines f where f.member_id = u.id and f.status = 'UNPAID') as outstanding
  from users u`

export function userDto(r: Row) {
  return {
    id: r.id,
    email: r.email,
    fullName: r.full_name,
    phone: r.phone,
    role: r.role,
    cardNumber: r.card_number,
    status: r.status,
    createdAt: r.created_at,
    activeLoans: Number(r.active_loans),
    overdueLoans: Number(r.overdue_loans),
    outstandingFines: fromCents(toCents(r.outstanding)),
  }
}

export async function userById(db: Db, id: number, now: Date) {
  const r = await one(db, `${USER_SELECT('$2')} where u.id = $1`, [id, now])
  return r ? userDto(r) : null
}

// ---- loans ----

export const LOAN_SELECT = `
  select l.*, c.barcode, b.id as book_id, b.title as book_title, b.authors as book_authors, b.cover_url,
    u.full_name as member_name, u.card_number as member_card,
    ib.full_name as issued_by_name, rb.full_name as returned_by_name,
    u.status as member_status,
    (select coalesce(sum(f.amount - f.paid_amount), 0) from fines f where f.member_id = l.member_id and f.status = 'UNPAID') as member_unpaid,
    (select count(*) from holds h where h.book_id = b.id and h.status = 'WAITING' and h.member_id <> l.member_id) as waiting_holds
  from loans l
  join copies c on c.id = l.copy_id
  join books b on b.id = c.book_id
  join users u on u.id = l.member_id
  left join users ib on ib.id = l.issued_by
  left join users rb on rb.id = l.returned_by`

/**
 * Every reason this loan can't be renewed right now, in the order the desk checks them: the loan has ended, it is
 * overdue, it has used every renewal, someone else is waiting for the book, or the member may not borrow.
 */
export function renewProblems(r: Row, s: Settings, now: Date): string[] {
  if (r.status !== 'ACTIVE') return ['This loan has already ended.']
  const problems: string[] = []
  if (now.getTime() > (r.due_at as Date).getTime()) problems.push("Overdue books can't be renewed. Please return it.")
  if (r.renewals >= s.maxRenewals) {
    problems.push(s.maxRenewals === 0
      ? "This library doesn't allow renewals."
      : `This book has been renewed the most times allowed (${s.maxRenewals}).`)
  }
  const waiting = Number(r.waiting_holds)
  if (waiting > 0) {
    problems.push(waiting === 1
      ? "Someone is waiting for this book, so it can't be renewed."
      : `${waiting} people are waiting for this book, so it can't be renewed.`)
  }
  const block = memberBlock(r.member_name, r.member_status, toCents(r.member_unpaid), s)
  if (block !== null) problems.push(block)
  return problems
}

export function loanDto(r: Row, s: Settings, now: Date) {
  const active = r.status === 'ACTIVE'
  const dueAt: Date = r.due_at
  const overdue = active && now.getTime() > dueAt.getTime()
  const end = active ? now : r.returned_at
  const days = r.status === 'LOST' ? 0 : daysOverdue(dueAt, end)
  const accrued = active ? overdueFine(s, dueAt, now) : 0
  const renewBlock = active ? (renewProblems(r, s, now)[0] ?? null) : null
  return {
    id: r.id,
    bookId: r.book_id,
    bookTitle: r.book_title,
    bookAuthors: r.book_authors,
    coverUrl: r.cover_url,
    copyId: r.copy_id,
    barcode: r.barcode,
    memberId: r.member_id,
    memberName: r.member_name,
    memberCard: r.member_card,
    checkedOutAt: r.checked_out_at,
    dueAt,
    returnedAt: r.returned_at,
    renewals: r.renewals,
    maxRenewals: s.maxRenewals,
    status: r.status,
    overdue,
    daysOverdue: days,
    accruedFine: fromCents(accrued),
    canRenew: active && renewBlock === null,
    renewBlockedReason: renewBlock,
    issuedByName: r.issued_by_name ?? null,
    returnedByName: r.returned_by_name ?? null,
    returnCondition: r.return_condition ?? null,
  }
}

export async function loanById(db: Db, id: number, s: Settings, now: Date) {
  const r = await one(db, `${LOAN_SELECT} where l.id = $1`, [id])
  return r ? loanDto(r, s, now) : null
}

// ---- holds ----

export const HOLD_SELECT = `
  select h.*, b.title as book_title, b.authors as book_authors, b.cover_url,
    u.full_name as member_name, u.card_number as member_card, c.barcode as copy_barcode,
    case when h.status = 'WAITING'
      then (select count(*) from holds h2 where h2.book_id = h.book_id and h2.status = 'WAITING' and h2.placed_at < h.placed_at) + 1
      else 0 end as position
  from holds h
  join books b on b.id = h.book_id
  join users u on u.id = h.member_id
  left join copies c on c.id = h.copy_id`

export function holdDto(r: Row) {
  return {
    id: r.id,
    bookId: r.book_id,
    bookTitle: r.book_title,
    bookAuthors: r.book_authors,
    coverUrl: r.cover_url,
    memberId: r.member_id,
    memberName: r.member_name,
    memberCard: r.member_card,
    status: r.status,
    placedAt: r.placed_at,
    readyAt: r.ready_at,
    expiresAt: r.expires_at,
    position: Number(r.position),
    copyBarcode: r.copy_barcode,
  }
}

export async function holdById(db: Db, id: number) {
  const r = await one(db, `${HOLD_SELECT} where h.id = $1`, [id])
  return r ? holdDto(r) : null
}

// ---- fines ----

export const FINE_SELECT = `
  select f.*, u.full_name as member_name, u.card_number as member_card, b.title as book_title, rb.full_name as resolved_by_name
  from fines f
  join users u on u.id = f.member_id
  left join users rb on rb.id = f.resolved_by
  left join loans l on l.id = f.loan_id
  left join copies c on c.id = l.copy_id
  left join books b on b.id = c.book_id`

/** What is still owed on a fine, in hundredths: nothing once it is paid or waived. */
export function fineBalance(r: Row): number {
  return r.status === 'UNPAID' ? Math.max(toCents(r.amount) - toCents(r.paid_amount ?? 0), 0) : 0
}

export function fineDto(r: Row) {
  return {
    id: r.id,
    memberId: r.member_id,
    memberName: r.member_name,
    memberCard: r.member_card,
    loanId: r.loan_id,
    bookTitle: r.book_title ?? null,
    amount: fromCents(toCents(r.amount)),
    paidAmount: fromCents(toCents(r.paid_amount ?? 0)),
    balance: fromCents(fineBalance(r)),
    reason: r.reason,
    status: r.status,
    note: r.note,
    createdAt: r.created_at,
    resolvedAt: r.resolved_at,
    resolvedByName: r.resolved_by_name ?? null,
  }
}

export async function fineById(db: Db, id: number) {
  const r = await one(db, `${FINE_SELECT} where f.id = $1`, [id])
  return r ? fineDto(r) : null
}

// ---- books ----

const GUTENBERG_URL = /^https:\/\/www\.gutenberg\.org\/ebooks\/(\d{1,8})\/?$/

/** The Project Gutenberg ebook number behind a book's read-online link, if it has one. */
export function gutenbergId(readUrl: string | null): number | null {
  if (!readUrl) return null
  const m = GUTENBERG_URL.exec(readUrl.trim())
  return m ? Number(m[1]) : null
}

export const BOOK_SELECT = `
  select b.*,
    (select count(*) from copies c where c.book_id = b.id and c.status not in ('LOST', 'WITHDRAWN')) as total_copies,
    (select count(*) from copies c where c.book_id = b.id and c.status = 'AVAILABLE') as available_copies
  from books b`

export function tagList(tags: string | null): string[] {
  if (!tags || tags.trim() === '') return []
  return tags.split(';').map((t) => t.trim()).filter((t) => t !== '')
}

export function joinTags(list: string[] | null): string | null {
  if (list === null) return null
  const joined = [...new Set(list.map((t) => t.trim()).filter((t) => t !== ''))].join(';')
  return joined === '' ? null : joined
}

export function bookSummary(r: Row) {
  return {
    id: r.id,
    isbn: r.isbn,
    title: r.title,
    subtitle: r.subtitle,
    authors: r.authors,
    genre: r.genre,
    language: r.language,
    publishedYear: r.published_year,
    coverUrl: r.cover_url,
    totalCopies: Number(r.total_copies),
    availableCopies: Number(r.available_copies),
    averageRating: Math.round(Number(r.rating_avg) * 10) / 10,
    ratingCount: r.rating_count,
    freeOnline: gutenbergId(r.read_url) !== null,
    price: r.price === null || r.price === undefined ? null : Number(r.price),
  }
}

export function copyDto(r: Row) {
  return {
    id: r.id,
    barcode: r.barcode,
    status: r.status,
    shelfLocation: r.shelf_location,
    condition: r.condition ?? 'GOOD',
    acquiredAt: r.acquired_at,
    dueAt: r.status === 'ON_LOAN' ? (r.loan_due_at ?? null) : null,
  }
}

export const COPY_SELECT = `
  select c.*, (select l.due_at from loans l where l.copy_id = c.id and l.status = 'ACTIVE' order by l.id limit 1) as loan_due_at
  from copies c`

export async function requireBook(db: Db, id: number): Promise<Row> {
  const b = await one(db, 'select * from books where id = $1', [id])
  if (!b) throw notFound('Book')
  return b
}

export async function bookDetail(db: Db, id: number, viewer: User | null, s: Settings, now: Date) {
  const b = await one(db, `${BOOK_SELECT} where b.id = $1`, [id])
  if (!b) throw notFound('Book')
  const summary = bookSummary(b)
  const copies = (await db.query(`${COPY_SELECT} where c.book_id = $1 order by c.id`, [id])).map(copyDto)
  const queue = await count(db, "select count(*) as n from holds where book_id = $1 and status = 'WAITING'", [id])
  let myHold = null
  let myLoan = null
  let myReview = null
  let favorite = false
  let myProgress: number | null = null
  if (viewer) {
    const h = await one(db, `${HOLD_SELECT} where h.book_id = $1 and h.member_id = $2 and h.status in ('WAITING', 'READY') order by h.id limit 1`, [id, viewer.id])
    myHold = h ? holdDto(h) : null
    const l = await one(db, `${LOAN_SELECT} where c.book_id = $1 and l.member_id = $2 and l.status = 'ACTIVE' order by l.id limit 1`, [id, viewer.id])
    myLoan = l ? loanDto(l, s, now) : null
    const r = await one(db, `${REVIEW_SELECT} where r.book_id = $1 and r.member_id = $2`, [id, viewer.id])
    myReview = r ? reviewDto(r, viewer) : null
    favorite = (await count(db, 'select count(*) as n from favorites where user_id = $1 and book_id = $2', [viewer.id, id])) > 0
    const p = await one<{ percent: number }>(db, 'select percent from reading_progress where user_id = $1 and book_id = $2', [viewer.id, id])
    myProgress = p ? Number(p.percent) : null
  }
  return {
    ...summary,
    freeOnline: undefined,
    publisher: b.publisher,
    pages: b.pages,
    description: b.description,
    tags: tagList(b.tags),
    createdAt: b.created_at,
    copies,
    holdQueueLength: queue,
    myHold,
    myLoan,
    myReview,
    readUrl: b.read_url,
    buyUrl: b.buy_url ?? null,
    readable: s.readerEnabled && gutenbergId(b.read_url) !== null,
    favorite,
    myProgress,
    file: b.file_key ? { name: b.file_name, type: b.file_type, size: b.file_size === null ? null : Number(b.file_size) } : null,
  }
}

// ---- reviews ----

export const REVIEW_SELECT = `
  select r.*, u.full_name as member_name from reviews r join users u on u.id = r.member_id`

export function reviewDto(r: Row, viewer: User | null) {
  return {
    id: r.id,
    bookId: r.book_id,
    rating: r.rating,
    comment: r.comment,
    memberName: r.member_name,
    createdAt: r.created_at,
    mine: viewer !== null && viewer.id === r.member_id,
  }
}

// ---- holds: where a freed copy goes ----

export async function makeReady(db: Db, holdId: number, bookId: number, memberId: number, copyId: number, s: Settings, now: Date) {
  const book = await one<{ title: string }>(db, 'select title from books where id = $1', [bookId])
  await db.query("update copies set status = 'ON_HOLD_SHELF' where id = $1", [copyId])
  await db.query("update holds set copy_id = $2, status = 'READY', ready_at = $3, expires_at = $4 where id = $1",
    [holdId, copyId, now, plusDays(now, s.holdPickupDays)])
  await notify(db, memberId, 'HOLD_READY', `Ready to collect: ${book?.title ?? ''}`,
    `Your hold is waiting at the desk for ${s.holdPickupDays} days.`, `/books/${bookId}`, now)
  const card = await one<{ card_number: string }>(db, 'select card_number from users where id = $1', [memberId])
  const copy = await one<{ barcode: string }>(db, 'select barcode from copies where id = $1', [copyId])
  await alertStaff(db, 'STAFF_AWAITING', `Awaiting collection: ${book?.title ?? ''}`,
    `Copy ${copy?.barcode ?? ''} is on the hold shelf for card ${card?.card_number ?? ''}.`, '/holds?status=READY', `ready:${holdId}:${now.getTime()}`, now)
}

/**
 * Decides where a copy that just became free goes: to the first person waiting for the book, or back on the
 * shelf. Returns the hold that was made ready, if any.
 */
export async function releaseCopy(db: Db, copyId: number, s: Settings, now: Date): Promise<{ id: number; member_id: number } | null> {
  const copy = await one<{ id: number; book_id: number; status: string }>(db, 'select id, book_id, status from copies where id = $1', [copyId])
  if (!copy || !['AVAILABLE', 'ON_LOAN', 'ON_HOLD_SHELF'].includes(copy.status)) return null
  const next = await one<{ id: number; member_id: number }>(db,
    "select id, member_id from holds where book_id = $1 and status = 'WAITING' order by placed_at, id limit 1 for update",
    [copy.book_id])
  if (next) {
    await makeReady(db, next.id, copy.book_id, next.member_id, copy.id, s, now)
  } else {
    await db.query("update copies set status = 'AVAILABLE' where id = $1", [copy.id])
  }
  return next
}

/** A new hold first in line gets a copy that is on the shelf right now. */
export async function readyIfFree(db: Db, holdId: number, bookId: number, memberId: number, placedAt: Date, s: Settings, now: Date) {
  const ahead = await count(db,
    "select count(*) as n from holds where book_id = $1 and status = 'WAITING' and placed_at < $2", [bookId, placedAt])
  if (ahead > 0) return
  const free = await one<{ id: number }>(db,
    "select id from copies where book_id = $1 and status = 'AVAILABLE' order by id limit 1 for update", [bookId])
  if (free) await makeReady(db, holdId, bookId, memberId, free.id, s, now)
}

/** Puts a ready hold back in the queue, when its copy is taken off the hold shelf by staff. */
export async function unreadyHoldOnCopy(db: Db, copyId: number) {
  await db.query(
    "update holds set status = 'WAITING', copy_id = null, ready_at = null, expires_at = null where copy_id = $1 and status = 'READY'",
    [copyId])
}

export function page<T>(content: T[], pageNo: number, size: number, total: number) {
  return { content, page: pageNo, size, totalElements: total, totalPages: size > 0 ? Math.ceil(total / size) : 0 }
}
