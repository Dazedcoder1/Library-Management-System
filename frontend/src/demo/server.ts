/**
 * Demo mode: a stand-in for the Shelfwise API that runs entirely in the browser.
 *
 * It's used for the static demo site (GitHub Pages), where there's no Java server. It follows the same
 * rules as the backend (loans, renewals, holds, fines, reviews, permissions) over sample data that is
 * kept in localStorage, so changes survive a reload. The real app never loads this file.
 */
import seed from './seed.json'
import freeBooks from './free-books.json'
import { textBody, textChapters } from './text'
import { cleanIsbn, isbnForms, openLibraryLookup } from './isbn'
import type { Illustration } from '../api/types'

const STORE_KEY = 'shelfwise.demo.v4'
const DAY = 86_400_000
const ZONE = 'Asia/Kolkata'

type Role = 'ADMIN' | 'LIBRARIAN' | 'MEMBER'

interface UserE { id: number; email: string; fullName: string; phone: string | null; role: Role; cardNumber: string; status: 'ACTIVE' | 'SUSPENDED'; createdAt: number; readingGoal?: number | null }
interface BookE { id: number; isbn: string | null; title: string; subtitle: string | null; authors: string; publisher: string | null; publishedYear: number | null; genre: string | null; language: string | null; pages: number | null; description: string | null; coverUrl: string | null; readUrl?: string | null; price?: number | null; buyUrl?: string | null; tags: string | null; loanCount: number; ratingAvg: number; ratingCount: number; createdAt: number; updatedAt: number }
interface CopyE { id: number; bookId: number; barcode: string; status: string; shelfLocation: string | null; acquiredAt: number; condition?: string }
interface RenewalE { at: number; by: number | null; oldDueAt: number; newDueAt: number }
interface LoanE {
  id: number; copyId: number; memberId: number; checkedOutAt: number; dueAt: number; returnedAt: number | null; renewals: number
  status: 'ACTIVE' | 'RETURNED' | 'LOST'; dueSoonNotified: boolean; overdueNotified: boolean
  // Kept by the circulation desk; loans saved before it have none.
  issuedBy?: number | null; returnedBy?: number | null; returnCondition?: 'GOOD' | 'DAMAGED' | 'LOST' | null; renewalLog?: RenewalE[]
}
interface HoldE { id: number; bookId: number; memberId: number; copyId: number | null; status: string; placedAt: number; readyAt: number | null; expiresAt: number | null }
interface FineE { id: number; memberId: number; loanId: number | null; amount: number; reason: string; status: 'UNPAID' | 'PAID' | 'WAIVED'; note: string | null; createdAt: number; resolvedAt: number | null; paidAmount?: number; resolvedBy?: number | null }
interface PaymentE { id: number; fineId: number; memberId: number; amount: number; method: string; reference: string | null; balanceAfter: number; receivedBy: number | null; requestKey: string | null; paidAt: number }
interface ReviewE { id: number; bookId: number; memberId: number; rating: number; comment: string | null; createdAt: number }
interface NotificationE { id: number; userId: number; type: string; title: string; message: string; link: string | null; isRead: boolean; createdAt: number; dedupeKey?: string }
interface ActivityE { id: number; actorId: number | null; actorName: string; action: string; details: string; createdAt: number; entityType?: 'BOOK' | 'MEMBER' | null; entityId?: number | null }
interface Settings { libraryName: string; currency: string; loanDays: number; renewalDays: number; maxRenewals: number; maxActiveLoans: number; finePerDay: number; maxFinePerLoan: number; lostItemFee: number; holdPickupDays: number; fineBlockThreshold: number; announcement?: string | null; allowRegistration?: boolean; readerEnabled?: boolean }
interface ProgressE { id: number; userId: number; bookId: number; position: number; percent: number; startedAt: number; updatedAt: number; finishedAt: number | null }
interface FavoriteE { userId: number; bookId: number; createdAt: number }
interface HighlightE { id: number; userId: number; bookId: number; startBlock: number; startChar: number; endBlock: number; endChar: number; quote: string; note: string | null; color: string; createdAt: number; updatedAt: number }
interface ChallengeE { id: number; title: string; description: string | null; goal: number; startsOn: string; endsOn: string; createdAt: number; members: { userId: number; joinedAt: number }[] }

interface State {
  users: UserE[]; books: BookE[]; copies: CopyE[]; loans: LoanE[]; holds: HoldE[]; fines: FineE[]
  reviews: ReviewE[]; notifications: NotificationE[]; activities: ActivityE[]; settings: Settings
  passwords: Record<string, string>
  progress: ProgressE[]; favorites: FavoriteE[]
  highlights: HighlightE[]; readingDays: Record<number, string[]>; challenges: ChallengeE[]
  payments: PaymentE[]; preferences: Record<number, Partial<StaffPrefs>>
}

const DEMO_PASSWORDS: Record<string, string> = {
  'admin@library.local': 'admin123',
  'librarian@library.local': 'librarian123',
}

// ---------------------------------------------------------------- state

let state: State | null = null

type FreeRow = [number, string, string | null, string, string, string | null, string | null, number, number, number]

/**
 * Turns the compact list of free Project Gutenberg books (free-books.json) into books with paper copies.
 * Ids follow on from the sample books, in list order, so they are the same on every visit.
 */
function freeCatalogue(now: number): { books: BookE[]; copies: CopyE[] } {
  const shelves = [...new Set((seed.copies as CopyE[]).map((c) => c.shelfLocation).filter((s): s is string => !!s))]
  let bookId = Math.max(0, ...(seed.books as BookE[]).map((b) => b.id))
  let copyId = Math.max(0, ...(seed.copies as CopyE[]).map((c) => c.id))
  const books: BookE[] = []
  const copies: CopyE[] = []
  for (const [gid, title, subtitle, authors, genre, tags, description, cover, daysAgo, count] of freeBooks.books as FreeRow[]) {
    const createdAt = now - daysAgo * DAY - ((gid * 7919) % DAY)
    const id = ++bookId
    books.push({
      id, isbn: null, title, subtitle, authors, publisher: 'Project Gutenberg', publishedYear: null, genre, language: 'English',
      pages: null, description, coverUrl: cover ? `https://www.gutenberg.org/cache/epub/${gid}/pg${gid}.cover.medium.jpg` : null,
      readUrl: `https://www.gutenberg.org/ebooks/${gid}`, tags, loanCount: 0, ratingAvg: 0, ratingCount: 0, createdAt, updatedAt: createdAt,
    })
    for (let i = 0; i < count; i++) {
      copies.push({
        id: ++copyId, bookId: id, barcode: `GB${gid}-${i + 1}`, status: 'AVAILABLE',
        shelfLocation: shelves.length ? shelves[(gid + i) % shelves.length] : null, acquiredAt: createdAt,
      })
    }
  }
  return { books, copies }
}

/** Builds fresh sample data. The seed stores times as offsets from "now", so the demo always looks current. */
function freshState(now = Date.now()): State {
  const shift = <T extends object>(rows: T[]): T[] =>
    rows.map((r) => {
      const out: Record<string, unknown> = { ...(r as Record<string, unknown>) }
      for (const [k, v] of Object.entries(out)) {
        if (typeof v === 'number' && /At$/.test(k)) out[k] = now + v
      }
      return out as T
    })
  const users = shift(seed.users as UserE[])
  const passwords: Record<string, string> = {}
  for (const u of users) passwords[u.email] = DEMO_PASSWORDS[u.email] ?? 'member123'
  const free = freeCatalogue(now)
  const books = [...shift(seed.books as BookE[]), ...free.books]
  return {
    users,
    books,
    copies: [...shift(seed.copies as CopyE[]), ...free.copies],
    loans: shift(seed.loans as LoanE[]),
    holds: shift(seed.holds as HoldE[]),
    fines: shift(seed.fines as FineE[]),
    reviews: shift(seed.reviews as ReviewE[]),
    notifications: shift(seed.notifications as NotificationE[]),
    activities: linkSeedActivities(shift(seed.activities as ActivityE[]), seed.books as BookE[]),
    settings: { announcement: null, allowRegistration: true, readerEnabled: true, ...(seed.settings as Settings) },
    passwords,
    ...sampleReading(users, books, now),
    highlights: [],
    readingDays: {},
    challenges: [sampleChallenge()],
    payments: [],
    preferences: {},
  }
}

/** Gives each sample member a few books in progress and a few favourites, so the shelf pages have something to show. */
function sampleReading(users: UserE[], books: BookE[], now: number) {
  const free = books.filter((b) => gutenbergId(b) != null).sort((a, b) => b.loanCount - a.loanCount || a.id - b.id).slice(0, 120)
  const progress: ProgressE[] = []
  const favorites: FavoriteE[] = []
  let seedN = 7
  const rand = () => ((seedN = (seedN * 16807) % 2147483647) - 1) / 2147483646
  if (!free.length) return { progress, favorites }
  for (const u of users.filter((x) => x.role === 'MEMBER')) {
    const picks = new Set<number>()
    const count = 2 + Math.floor(rand() * 3)
    while (picks.size < count) picks.add(free[Math.floor(rand() * Math.min(free.length, 40))].id)
    for (const bookId of picks) {
      const finished = rand() < 0.33
      const started = now - Math.floor((5 + rand() * 60) * DAY)
      const updated = Math.min(now - 3_600_000, started + Math.floor(rand() * 20 * DAY))
      const percent = finished ? 100 : Math.round((5 + rand() * 80) * 100) / 100
      progress.push({ id: progress.length + 1, userId: u.id, bookId, position: 0, percent, startedAt: started, updatedAt: updated, finishedAt: finished ? updated : null })
    }
    const favs = new Set<number>()
    while (favs.size < 3) favs.add(free[Math.floor(rand() * free.length)].id)
    for (const bookId of favs) favorites.push({ userId: u.id, bookId, createdAt: now - Math.floor(rand() * 30 * DAY) })
  }
  return { progress, favorites }
}

/**
 * What is kept in localStorage. Ten thousand books with their copies are too big for it, so books and copies
 * are kept as changes from the sample data the demo started with (rebuilt from `startedAt`).
 */
interface Saved {
  startedAt: number
  state: Omit<State, 'books' | 'copies'>
  books: Changes<BookE>
  copies: Changes<CopyE>
}
interface Changes<T> { changed: T[]; removed: number[] }

let startedAt = 0
let base: { books: Map<number, string>; copies: Map<number, string> } | null = null

function remember(books: BookE[], copies: CopyE[]) {
  base = {
    books: new Map(books.map((b) => [b.id, JSON.stringify(b)])),
    copies: new Map(copies.map((c) => [c.id, JSON.stringify(c)])),
  }
}

function changesFrom<T extends { id: number }>(rows: T[], original: Map<number, string>): Changes<T> {
  const present = new Set<number>()
  const changed: T[] = []
  for (const r of rows) {
    present.add(r.id)
    if (original.get(r.id) !== JSON.stringify(r)) changed.push(r)
  }
  const removed = [...original.keys()].filter((id) => !present.has(id))
  return { changed, removed }
}

function applyChanges<T extends { id: number }>(rows: T[], changes: Changes<T>): T[] {
  const removed = new Set(changes.removed)
  const byId = new Map(changes.changed.map((r) => [r.id, r]))
  const out = rows.filter((r) => !removed.has(r.id)).map((r) => byId.get(r.id) ?? r)
  const known = new Set(rows.map((r) => r.id))
  for (const r of changes.changed) if (!known.has(r.id)) out.push(r)
  return out.sort((a, b) => a.id - b.id)
}

function db(): State {
  if (state) return state
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (raw) {
      const saved = JSON.parse(raw) as Saved
      const fresh = freshState(saved.startedAt)
      remember(fresh.books, fresh.copies)
      startedAt = saved.startedAt
      state = { ...saved.state, books: applyChanges(fresh.books, saved.books), copies: applyChanges(fresh.copies, saved.copies) } as State
    }
  } catch {
    state = null
  }
  if (!state) {
    startedAt = Date.now()
    state = freshState(startedAt)
    remember(state.books, state.copies)
  }
  state.progress ??= []
  state.favorites ??= []
  state.highlights ??= []
  state.readingDays ??= {}
  state.challenges ??= [sampleChallenge()]
  state.payments ??= []
  state.preferences ??= {}
  return state
}

/** A reading challenge running this month, so the demo shows how challenges look. */
function sampleChallenge(): ChallengeE {
  const today = dayKey(Date.now())
  const [y, m] = today.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return {
    id: 1,
    title: 'Winter reading challenge',
    description: 'Read 3 books before the month ends. Any book counts, free or borrowed.',
    goal: 3,
    startsOn: `${today.slice(0, 7)}-01`,
    endsOn: `${today.slice(0, 7)}-${String(last).padStart(2, '0')}`,
    createdAt: Date.now(),
    members: [],
  }
}

function save() {
  if (!state || !base) return
  try {
    const { books, copies, ...rest } = state
    const saved: Saved = { startedAt, state: rest, books: changesFrom(books, base.books), copies: changesFrom(copies, base.copies) }
    localStorage.setItem(STORE_KEY, JSON.stringify(saved))
  } catch {
    /* storage full or blocked: the demo still works until the page is reloaded */
  }
}

/** Reads the demo data again from storage, as a page reload would (used by tests). */
export function reloadDemo() {
  state = null
  base = null
}

/** Puts the sample data back the way it started. */
export function resetDemo() {
  startedAt = Date.now()
  state = freshState(startedAt)
  remember(state.books, state.copies)
  save()
}

function nextId(rows: { id: number }[]) {
  return rows.reduce((m, r) => Math.max(m, r.id), 0) + 1
}

// ---------------------------------------------------------------- errors and helpers

class HttpError extends Error {
  constructor(public status: number, message: string, public fieldErrors?: Record<string, string>) {
    super(message)
  }
}
const notFound = (what: string) => new HttpError(404, `${what} not found.`)
const conflict = (msg: string) => new HttpError(409, msg)
const badRequest = (msg: string) => new HttpError(400, msg)
const forbidden = (msg = "You don't have access to this.") => new HttpError(403, msg)

function invalid(errors: Record<string, string>) {
  if (Object.keys(errors).length) throw new HttpError(400, 'Please check the highlighted fields.', errors)
}

const iso = (t: number | null | undefined) => (t == null ? null : new Date(t).toISOString())
const money = (n: number) => Math.round(n * 100) / 100
const lower = (s: string | null | undefined) => (s ?? '').toLowerCase()
const blankToNull = (s: unknown) => (typeof s === 'string' && s.trim() ? s.trim() : null)
const isStaff = (u: UserE) => u.role === 'ADMIN' || u.role === 'LIBRARIAN'
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function clamp(size: unknown) {
  const n = Number(size)
  if (!Number.isFinite(n) || n <= 0) return 20
  return Math.min(n, 100)
}

function paginate<T, R>(rows: T[], page: unknown, size: unknown, map: (t: T) => R) {
  const s = clamp(size)
  const p = Math.max(0, Number(page) || 0)
  return {
    content: rows.slice(p * s, p * s + s).map(map),
    page: p,
    size: s,
    totalElements: rows.length,
    totalPages: Math.ceil(rows.length / s),
  }
}

const userById = (id: number) => db().users.find((u) => u.id === id)
const bookById = (id: number) => db().books.find((b) => b.id === id)
const copyById = (id: number) => db().copies.find((c) => c.id === id)

function requireUser(id: number) {
  const u = userById(id)
  if (!u) throw notFound('Member')
  return u
}
function requireBook(id: number) {
  const b = bookById(id)
  if (!b) throw notFound('Book')
  return b
}

// ---------------------------------------------------------------- side effects

function notify(userId: number, type: string, title: string, message: string, link: string | null) {
  const s = db()
  s.notifications.push({ id: nextId(s.notifications), userId, type, title, message, link, isRead: false, createdAt: Date.now() })
}

interface StaffPrefs {
  tableDensity: 'comfortable' | 'compact'; catalogueView: 'grid' | 'list'; circulationTab: 'ACTIVE' | 'OVERDUE' | 'RETURNED' | 'LOST' | 'ALL'
  dashboardRange: '7' | '30' | '90' | '365'; mutedAlerts: string[]; reduceMotion: boolean; largerText: boolean
}
const DEFAULT_PREFS: StaffPrefs = { tableDensity: 'comfortable', catalogueView: 'grid', circulationTab: 'ACTIVE', dashboardRange: '30', mutedAlerts: [], reduceMotion: false, largerText: false }
const prefsOf = (userId: number): StaffPrefs => ({ ...DEFAULT_PREFS, ...(db().preferences[userId] ?? {}) })

const STAFF_ALERTS = ['STAFF_OVERDUE', 'STAFF_HOLD_REQUEST', 'STAFF_AWAITING', 'STAFF_EXPIRING', 'STAFF_INVENTORY', 'STAFF_DAMAGED', 'STAFF_LOST', 'STAFF_PAYMENT', 'STAFF_ANNOUNCE']

/** Sends one alert to every active librarian and admin except `except`, once per key, like the server. */
function alertStaff(type: string, title: string, message: string, link: string | null, key: string, except: number | null = null) {
  const s = db()
  let sent = 0
  for (const u of s.users.filter((u) => isStaff(u) && u.status === 'ACTIVE' && u.id !== except && !prefsOf(u.id).mutedAlerts.includes(type))) {
    if (s.notifications.some((n) => n.userId === u.id && n.dedupeKey === key)) continue
    s.notifications.push({ id: nextId(s.notifications), userId: u.id, type, title, message, link, isRead: false, createdAt: Date.now(), dedupeKey: key })
    sent++
  }
  return sent
}

type About = { type: 'BOOK' | 'MEMBER'; id: number }

function record(actor: UserE | null, action: string, details: string, about?: About) {
  const s = db()
  s.activities.push({
    id: nextId(s.activities), actorId: actor?.id ?? null, actorName: actor?.fullName ?? 'System', action, details: details.slice(0, 500),
    createdAt: Date.now(), entityType: about?.type ?? null, entityId: about?.id ?? null,
  })
}

// ---------------------------------------------------------------- rules

function daysOverdue(dueAt: number, at: number) {
  if (at <= dueAt) return 0
  return Math.ceil((at - dueAt) / DAY)
}

function overdueFine(dueAt: number, at: number) {
  const { finePerDay, maxFinePerLoan } = db().settings
  const raw = daysOverdue(dueAt, at) * finePerDay
  return money(maxFinePerLoan > 0 ? Math.min(raw, maxFinePerLoan) : raw)
}

/** What is still owed on a fine: nothing once it is paid or waived. */
const fineBalance = (f: FineE) => (f.status === 'UNPAID' ? money(f.amount - (f.paidAmount ?? 0)) : 0)

function unpaidTotal(memberId: number) {
  return money(db().fines.filter((f) => f.memberId === memberId && f.status === 'UNPAID').reduce((a, f) => a + fineBalance(f), 0))
}

function borrowProblem(member: UserE): string | null {
  const s = db().settings
  if (member.status !== 'ACTIVE') return `${member.fullName}'s account is suspended.`
  const unpaid = unpaidTotal(member.id)
  if (s.fineBlockThreshold > 0 && unpaid >= s.fineBlockThreshold) {
    return `${member.fullName} has ${unpaid.toFixed(2)} ${s.currency} in unpaid fines. Fines need to be paid before borrowing.`
  }
  return null
}

/** Every reason a loan can't be renewed right now, in the order the desk explains them (same rules as the server). */
function renewProblems(l: LoanE): string[] {
  if (l.status !== 'ACTIVE') return ['This loan has already ended.']
  const s = db().settings
  const problems: string[] = []
  if (l.dueAt < Date.now()) problems.push("Overdue books can't be renewed. Please return it.")
  if (l.renewals >= s.maxRenewals) {
    problems.push(s.maxRenewals === 0 ? "This library doesn't allow renewals." : `This book has been renewed the most times allowed (${s.maxRenewals}).`)
  }
  const waiting = othersWaiting(l)
  if (waiting > 0) {
    problems.push(waiting === 1 ? "Someone is waiting for this book, so it can't be renewed." : `${waiting} people are waiting for this book, so it can't be renewed.`)
  }
  const block = borrowProblem(userById(l.memberId)!)
  if (block) problems.push(block)
  return problems
}

/** Members other than the borrower waiting for this loan's book; the borrower's own hold doesn't stop a renewal. */
function othersWaiting(l: LoanE) {
  const bookId = copyById(l.copyId)!.bookId
  return db().holds.filter((h) => h.bookId === bookId && h.status === 'WAITING' && h.memberId !== l.memberId).length
}

function checkCanBorrow(member: UserE) {
  const problem = borrowProblem(member)
  if (problem) throw conflict(problem)
}

const ACTIVE_HOLD = ['WAITING', 'READY']

function makeReady(h: HoldE, copy: CopyE) {
  const s = db().settings
  const now = Date.now()
  copy.status = 'ON_HOLD_SHELF'
  h.copyId = copy.id
  h.status = 'READY'
  h.readyAt = now
  h.expiresAt = now + s.holdPickupDays * DAY
  notify(h.memberId, 'HOLD_READY', `Ready to collect: ${bookById(h.bookId)!.title}`, `Your hold is waiting at the desk for ${s.holdPickupDays} days.`, `/books/${h.bookId}`)
  alertStaff('STAFF_AWAITING', `Awaiting collection: ${bookById(h.bookId)!.title}`, `Copy ${copy.barcode} is on the hold shelf for card ${userById(h.memberId)!.cardNumber}.`, '/holds?status=READY', `ready:${h.id}:${now}`)
}

/** Passes a freed copy to the first person waiting for the book, or puts it back on the shelf. */
function releaseCopy(copy: CopyE): HoldE | null {
  if (!['AVAILABLE', 'ON_LOAN', 'ON_HOLD_SHELF'].includes(copy.status)) return null
  const next = db()
    .holds.filter((h) => h.bookId === copy.bookId && h.status === 'WAITING')
    .sort((a, b) => a.placedAt - b.placedAt || a.id - b.id)[0]
  if (next) makeReady(next, copy)
  else copy.status = 'AVAILABLE'
  return next ?? null
}

/** The backend runs these on a timer. Here they run before each request. */
function runJobs() {
  const s = db()
  const now = Date.now()
  let changed = expireHolds() > 0
  for (const h of s.holds.filter((h) => h.status === 'READY' && h.expiresAt != null && h.expiresAt >= now && h.expiresAt <= now + DAY && h.readyAt != null)) {
    const link = `/books/${h.bookId}`
    if (s.notifications.some((n) => n.userId === h.memberId && n.type === 'HOLD_REMINDER' && n.link === link && n.createdAt >= h.readyAt!)) continue
    notify(h.memberId, 'HOLD_REMINDER', `Last day to collect: ${bookById(h.bookId)!.title}`,
      'Your hold is still waiting at the desk. Please collect it within a day, or it goes to the next person.', link)
    alertStaff('STAFF_EXPIRING', `Collection ends soon: ${bookById(h.bookId)!.title}`,
      `The hold for card ${userById(h.memberId)!.cardNumber} ends within a day. If nobody collects it, the copy goes to the next person.`, '/holds?status=READY', `expiring:${h.id}:${h.readyAt}`)
    changed = true
  }
  return finishJobs(changed)
}

/** Expires ready holds nobody collected in time and passes each copy on. Returns how many expired. */
function expireHolds() {
  const s = db()
  const now = Date.now()
  let count = 0
  for (const h of s.holds.filter((h) => h.status === 'READY' && h.expiresAt != null && h.expiresAt < now)) {
    const copy = h.copyId ? copyById(h.copyId) : undefined
    const book = bookById(h.bookId)!
    h.status = 'EXPIRED'
    h.copyId = null
    notify(h.memberId, 'HOLD_EXPIRED', `Hold expired: ${book.title}`, 'The pickup time ran out, so the copy went to the next person.', `/books/${book.id}`)
    record(null, 'HOLD_EXPIRED', `expired ${userById(h.memberId)!.fullName}'s hold on ${book.title}`, { type: 'BOOK', id: book.id })
    if (copy) {
      copy.status = 'AVAILABLE'
      releaseCopy(copy)
    }
    count++
  }
  return count
}

function finishJobs(changedSoFar: boolean) {
  const s = db()
  const now = Date.now()
  let changed = changedSoFar
  const wentOverdue: { id: number; title: string; barcode: string }[] = []
  for (const l of s.loans.filter((l) => l.status === 'ACTIVE')) {
    const book = bookById(copyById(l.copyId)!.bookId)!
    if (!l.dueSoonNotified && l.dueAt >= now && l.dueAt <= now + 2 * DAY) {
      notify(l.memberId, 'DUE_SOON', `Due soon: ${book.title}`, 'Please return or renew it in the next two days.', '/account')
      l.dueSoonNotified = true
      changed = true
    }
    if (!l.overdueNotified && l.dueAt < now) {
      notify(l.memberId, 'OVERDUE', `Overdue: ${book.title}`, "This book is past its due date. A daily late fee applies until it's returned.", '/account')
      l.overdueNotified = true
      wentOverdue.push({ id: l.id, title: book.title, barcode: copyById(l.copyId)!.barcode })
      changed = true
    }
  }
  if (wentOverdue.length > 0) {
    const first = wentOverdue[0]
    alertStaff('STAFF_OVERDUE', wentOverdue.length === 1 ? `Overdue: ${first.title}` : `${wentOverdue.length} books went overdue`,
      wentOverdue.length === 1
        ? `Copy ${first.barcode} is past its due date.`
        : `${wentOverdue.slice(0, 3).map((l) => l.title).join(', ')}${wentOverdue.length > 3 ? ` and ${wentOverdue.length - 3} more` : ''} are past their due dates.`,
      '/circulation?tab=OVERDUE', `overdue:${Math.min(...wentOverdue.map((l) => l.id))}`)
  }
  for (const b of s.books) {
    const waiting = s.holds.filter((h) => h.bookId === b.id && h.status === 'WAITING')
    if (waiting.length === 0 || s.copies.some((c) => c.bookId === b.id && ['AVAILABLE', 'ON_LOAN', 'ON_HOLD_SHELF'].includes(c.status))) continue
    const sent = alertStaff('STAFF_INVENTORY', `No usable copies: ${b.title}`,
      `${waiting.length} ${waiting.length === 1 ? 'person is' : 'people are'} waiting, but every copy is damaged, lost or withdrawn.`,
      `/books/${b.id}`, `nocopies:${b.id}:${Math.min(...waiting.map((h) => h.id))}`)
    if (sent > 0) changed = true
  }
  if (changed) save()
}

// ---------------------------------------------------------------- response shapes

function userDto(u: UserE) {
  const now = Date.now()
  const active = db().loans.filter((l) => l.memberId === u.id && l.status === 'ACTIVE')
  return {
    id: u.id, email: u.email, fullName: u.fullName, phone: u.phone, role: u.role, cardNumber: u.cardNumber,
    status: u.status, createdAt: iso(u.createdAt), activeLoans: active.length,
    overdueLoans: active.filter((l) => l.dueAt < now).length, outstandingFines: unpaidTotal(u.id),
  }
}

function loanDto(l: LoanE) {
  const s = db().settings
  const now = Date.now()
  const copy = copyById(l.copyId)!
  const book = bookById(copy.bookId)!
  const m = userById(l.memberId)!
  const active = l.status === 'ACTIVE'
  const overdue = active && l.dueAt < now
  const end = active ? now : (l.returnedAt ?? now)
  const renewBlock = active ? (renewProblems(l)[0] ?? null) : null
  return {
    id: l.id, bookId: book.id, bookTitle: book.title, bookAuthors: book.authors, coverUrl: book.coverUrl,
    copyId: copy.id, barcode: copy.barcode, memberId: m.id, memberName: m.fullName, memberCard: m.cardNumber,
    checkedOutAt: iso(l.checkedOutAt), dueAt: iso(l.dueAt), returnedAt: iso(l.returnedAt), renewals: l.renewals,
    maxRenewals: s.maxRenewals, status: l.status, overdue,
    daysOverdue: l.status === 'LOST' ? 0 : daysOverdue(l.dueAt, end),
    accruedFine: active ? overdueFine(l.dueAt, now) : 0,
    canRenew: active && renewBlock === null,
    renewBlockedReason: renewBlock,
    issuedByName: l.issuedBy ? (userById(l.issuedBy)?.fullName ?? null) : null,
    returnedByName: l.returnedBy ? (userById(l.returnedBy)?.fullName ?? null) : null,
    returnCondition: l.returnCondition ?? null,
  }
}

function holdDto(h: HoldE) {
  const book = bookById(h.bookId)!
  const m = userById(h.memberId)!
  const position = h.status === 'WAITING'
    ? db().holds.filter((o) => o.bookId === h.bookId && o.status === 'WAITING' && o.placedAt < h.placedAt).length + 1
    : 0
  return {
    id: h.id, bookId: book.id, bookTitle: book.title, bookAuthors: book.authors, coverUrl: book.coverUrl,
    memberId: m.id, memberName: m.fullName, memberCard: m.cardNumber, status: h.status, placedAt: iso(h.placedAt),
    readyAt: iso(h.readyAt), expiresAt: iso(h.expiresAt), position,
    copyBarcode: h.copyId ? (copyById(h.copyId)?.barcode ?? null) : null,
  }
}

function fineDto(f: FineE) {
  const loan = f.loanId ? db().loans.find((l) => l.id === f.loanId) : undefined
  const title = loan ? bookById(copyById(loan.copyId)!.bookId)!.title : null
  const member = userById(f.memberId)!
  return {
    id: f.id, memberId: f.memberId, memberName: member.fullName, memberCard: member.cardNumber, loanId: f.loanId, bookTitle: title,
    amount: f.amount, paidAmount: money(f.paidAmount ?? 0), balance: fineBalance(f), reason: f.reason, status: f.status, note: f.note,
    createdAt: iso(f.createdAt), resolvedAt: iso(f.resolvedAt), resolvedByName: f.resolvedBy ? (userById(f.resolvedBy)?.fullName ?? null) : null,
  }
}

function paymentDto(p: PaymentE) {
  const f = db().fines.find((x) => x.id === p.fineId)!
  const fine = fineDto(f)
  return {
    id: p.id, fineId: p.fineId, memberId: p.memberId, memberName: fine.memberName, memberCard: fine.memberCard, amount: p.amount,
    method: p.method, reference: p.reference, balanceAfter: p.balanceAfter, fineAmount: f.amount, fineReason: f.reason, bookTitle: fine.bookTitle,
    receivedByName: p.receivedBy ? (userById(p.receivedBy)?.fullName ?? null) : null, paidAt: iso(p.paidAt),
  }
}

function reviewDto(r: ReviewE, viewer: UserE | null) {
  return {
    id: r.id, bookId: r.bookId, rating: r.rating, comment: r.comment, memberName: userById(r.memberId)?.fullName ?? 'Former member',
    createdAt: iso(r.createdAt), mine: viewer?.id === r.memberId,
  }
}

function copyDto(c: CopyE) {
  const loan = c.status === 'ON_LOAN' ? db().loans.find((l) => l.copyId === c.id && l.status === 'ACTIVE') : undefined
  return { id: c.id, barcode: c.barcode, status: c.status, shelfLocation: c.shelfLocation, condition: c.condition ?? 'GOOD', acquiredAt: iso(c.acquiredAt), dueAt: iso(loan?.dueAt) }
}

function bookSummary(b: BookE) {
  const copies = db().copies.filter((c) => c.bookId === b.id)
  return {
    id: b.id, isbn: b.isbn, title: b.title, subtitle: b.subtitle, authors: b.authors, genre: b.genre, language: b.language,
    publishedYear: b.publishedYear, coverUrl: b.coverUrl,
    totalCopies: copies.filter((c) => c.status !== 'LOST' && c.status !== 'WITHDRAWN').length,
    availableCopies: copies.filter((c) => c.status === 'AVAILABLE').length,
    averageRating: Math.round(b.ratingAvg * 10) / 10, ratingCount: b.ratingCount,
    freeOnline: gutenbergId(b) !== null,
    price: b.price ?? null,
  }
}

const tagList = (b: BookE) => (b.tags ? b.tags.split(';').map((t) => t.trim()).filter(Boolean) : [])

function bookDetail(b: BookE, viewer: UserE | null) {
  const s = db()
  const myHold = viewer ? s.holds.find((h) => h.bookId === b.id && h.memberId === viewer.id && ACTIVE_HOLD.includes(h.status)) : undefined
  const myLoan = viewer ? s.loans.find((l) => l.memberId === viewer.id && l.status === 'ACTIVE' && copyById(l.copyId)!.bookId === b.id) : undefined
  const myReview = viewer ? s.reviews.find((r) => r.bookId === b.id && r.memberId === viewer.id) : undefined
  return {
    ...bookSummary(b), publisher: b.publisher, pages: b.pages, description: b.description, tags: tagList(b),
    readUrl: b.readUrl ?? null,
    buyUrl: b.buyUrl ?? null,
    readable: readable(b),
    favorite: viewer ? s.favorites.some((f) => f.userId === viewer.id && f.bookId === b.id) : false,
    myProgress: viewer ? (s.progress.find((p) => p.userId === viewer.id && p.bookId === b.id)?.percent ?? null) : null,
    createdAt: iso(b.createdAt),
    copies: s.copies.filter((c) => c.bookId === b.id).sort((a, c) => a.id - c.id).map(copyDto),
    holdQueueLength: s.holds.filter((h) => h.bookId === b.id && h.status === 'WAITING').length,
    myHold: myHold ? holdDto(myHold) : null,
    myLoan: myLoan ? loanDto(myLoan) : null,
    myReview: myReview ? reviewDto(myReview, viewer) : null,
  }
}

function authResponse(u: UserE) {
  return { token: `demo.${u.id}.${Date.now()}`, expiresAt: iso(Date.now() + 12 * 3_600_000), user: userDto(u) }
}

// ---------------------------------------------------------------- actions

function newCard() {
  for (;;) {
    const card = `LIB-${100000 + Math.floor(Math.random() * 900000)}`
    if (!db().users.some((u) => u.cardNumber === card)) return card
  }
}
function newBarcode() {
  for (;;) {
    const code = `BC${1000000 + Math.floor(Math.random() * 9000000)}`
    if (!db().copies.some((c) => c.barcode === code)) return code
  }
}

function createUser(body: Record<string, unknown>, role: Role) {
  const s = db()
  const errors: Record<string, string> = {}
  const fullName = blankToNull(body.fullName)
  const email = lower(blankToNull(body.email))
  const password = typeof body.password === 'string' ? body.password : ''
  if (!fullName) errors.fullName = 'Enter a name'
  if (!email) errors.email = 'Enter an email address'
  else if (!EMAIL.test(email)) errors.email = 'Enter a valid email address'
  if (password.length < 8) errors.password = 'Use at least 8 characters'
  invalid(errors)
  if (s.users.some((u) => u.email === email)) throw conflict('An account with this email already exists.')
  const u: UserE = { id: nextId(s.users), email, fullName: fullName!, phone: blankToNull(body.phone), role, cardNumber: newCard(), status: 'ACTIVE', createdAt: Date.now() }
  s.users.push(u)
  s.passwords[email] = password
  return u
}

function copyProblem(member: UserE, copy: CopyE): string | null {
  if (copy.status === 'AVAILABLE') return null
  if (copy.status === 'ON_HOLD_SHELF') {
    const reserved = db().holds.find((h) => h.copyId === copy.id && h.status === 'READY')
    return reserved && reserved.memberId !== member.id ? `This copy is on the hold shelf for ${userById(reserved.memberId)!.fullName}.` : null
  }
  if (copy.status === 'ON_LOAN') return 'This copy is already on loan. Return it first.'
  return `This copy is marked ${copy.status.toLowerCase().replace(/_/g, ' ')} and can't be lent.`
}

/** Every reason this member can't take this copy now, in the order the desk checks them. */
function lendProblems(member: UserE, copy: CopyE): string[] {
  const s = db()
  const problems: string[] = []
  const borrow = borrowProblem(member)
  if (borrow) problems.push(borrow)
  const active = s.loans.filter((l) => l.memberId === member.id && l.status === 'ACTIVE')
  if (active.length >= s.settings.maxActiveLoans) problems.push(`${member.fullName} already has ${active.length} books out, the most allowed.`)
  const byCopy = copyProblem(member, copy)
  if (byCopy) problems.push(byCopy)
  else if (active.some((l) => copyById(l.copyId)?.bookId === copy.bookId)) problems.push(`${member.fullName} already has a copy of this book on loan.`)
  return problems
}

function lend(member: UserE, copy: CopyE, staff: UserE) {
  const s = db()
  const problems = lendProblems(member, copy)
  if (problems.length) throw conflict(problems[0])
  const book = bookById(copy.bookId)!
  const memberHold = s.holds.find((h) => h.bookId === book.id && h.memberId === member.id && ACTIVE_HOLD.includes(h.status))
  if (memberHold) {
    const reservedCopy = memberHold.copyId ? copyById(memberHold.copyId) : undefined
    memberHold.status = 'FULFILLED'
    memberHold.copyId = null
    if (reservedCopy && reservedCopy.id !== copy.id) {
      reservedCopy.status = 'AVAILABLE'
      releaseCopy(reservedCopy)
    }
  }
  const now = Date.now()
  const loan: LoanE = { id: nextId(s.loans), copyId: copy.id, memberId: member.id, checkedOutAt: now, dueAt: now + s.settings.loanDays * DAY, returnedAt: null, renewals: 0, status: 'ACTIVE', dueSoonNotified: false, overdueNotified: false, issuedBy: staff.id }
  copy.status = 'ON_LOAN'
  book.loanCount++
  s.loans.push(loan)
  record(staff, 'CHECKOUT', `checked out ${book.title} to ${member.fullName}`, { type: 'BOOK', id: book.id })
  return loan
}

function newFine(memberId: number, loanId: number | null, amount: number, reason: string, note: string | null) {
  const s = db()
  const f: FineE = { id: nextId(s.fines), memberId, loanId, amount: money(amount), reason, status: 'UNPAID', note, createdAt: Date.now(), resolvedAt: null }
  s.fines.push(f)
  return f
}

interface ReturnOptions { condition: 'GOOD' | 'DAMAGED'; damageCharge: number | null; note: string | null }

/** Reads the optional return details the same way the server does. */
function returnOptions(body: Body): ReturnOptions {
  const condition = body.condition == null || body.condition === '' ? 'GOOD' : body.condition
  if (condition !== 'GOOD' && condition !== 'DAMAGED') throw badRequest("The request couldn't be read. Please check the values and try again.")
  let damageCharge: number | null = null
  if (body.damageCharge != null && body.damageCharge !== '') {
    damageCharge = Number(body.damageCharge)
    if (!Number.isFinite(damageCharge)) throw badRequest("The request couldn't be read. Please check the values and try again.")
    if (damageCharge < 0.01) invalid({ damageCharge: 'Enter an amount above zero, or leave it empty' })
    if (condition !== 'DAMAGED') invalid({ damageCharge: 'A damage charge only goes with a damaged return' })
  }
  return { condition, damageCharge, note: blankToNull(body.note) }
}

function doReturn(loan: LoanE, staff: UserE, opts: ReturnOptions = { condition: 'GOOD', damageCharge: null, note: null }) {
  if (loan.status !== 'ACTIVE') throw conflict('This loan has already ended.')
  const s = db().settings
  const now = Date.now()
  const copy = copyById(loan.copyId)!
  const book = bookById(copy.bookId)!
  const member = userById(loan.memberId)!
  loan.returnedAt = now
  loan.status = 'RETURNED'
  loan.returnedBy = staff.id
  loan.returnCondition = opts.condition
  let fine: FineE | null = null
  const amount = overdueFine(loan.dueAt, now)
  if (amount > 0) {
    const days = daysOverdue(loan.dueAt, now)
    const label = `${days} ${days === 1 ? 'day' : 'days'}`
    fine = newFine(member.id, loan.id, amount, 'OVERDUE', `${label} late`)
    notify(member.id, 'FINE', `Late fee for ${book.title}`, `A fine of ${amount.toFixed(2)} ${s.currency} was added because the book came back ${label} late.`, '/account')
  }
  let damageFine: FineE | null = null
  let ready: HoldE | null = null
  if (opts.condition === 'DAMAGED') {
    // A damaged copy goes to the repair shelf, not to the next person waiting.
    copy.status = 'DAMAGED'
    alertStaff('STAFF_DAMAGED', `Damaged on return: ${book.title}`, `Copy ${copy.barcode} came back damaged and is off the shelf until it's repaired.`,
      `/copies?status=DAMAGED&q=${encodeURIComponent(copy.barcode)}`, `damaged:${copy.id}:${Date.now()}`, staff.id)
    if (opts.damageCharge !== null) {
      damageFine = newFine(member.id, loan.id, opts.damageCharge, 'DAMAGE', opts.note ?? `Damaged copy ${copy.barcode}`)
      notify(member.id, 'FINE', `Damage charge for ${book.title}`, `A charge of ${damageFine.amount.toFixed(2)} ${s.currency} was added because the book came back damaged.`, '/account')
    }
  } else {
    ready = releaseCopy(copy)
  }
  record(staff, 'RETURN', `checked in ${book.title} from ${member.fullName}${opts.condition === 'DAMAGED' ? ' (damaged)' : ''}`, { type: 'BOOK', id: book.id })
  return {
    loan: loanDto(loan),
    fine: fine ? fineDto(fine) : null,
    damageFine: damageFine ? fineDto(damageFine) : null,
    holdReadyFor: ready ? { holdId: ready.id, memberName: userById(ready.memberId)!.fullName } : null,
  }
}

function refreshRating(bookId: number) {
  const b = bookById(bookId)!
  const rs = db().reviews.filter((r) => r.bookId === bookId)
  b.ratingCount = rs.length
  b.ratingAvg = rs.length ? rs.reduce((a, r) => a + r.rating, 0) / rs.length : 0
}

function normalizeIsbn(isbn: unknown) {
  const v = blankToNull(isbn)
  return v ? v.replace(/[^0-9Xx]/g, '').toUpperCase() || null : null
}

function applyBook(b: BookE, body: Record<string, unknown>) {
  const errors: Record<string, string> = {}
  if (!blankToNull(body.title)) errors.title = 'Enter a title'
  if (!blankToNull(body.authors)) errors.authors = 'Enter at least one author'
  const readUrl = blankToNull(body.readUrl)
  if (readUrl && !/^https?:\/\//i.test(readUrl)) errors.readUrl = 'Enter a web address that starts with http:// or https://'
  const rawPrice = body.price === undefined || body.price === null || body.price === '' ? null : Number(body.price)
  if (rawPrice !== null && !Number.isFinite(rawPrice)) throw badRequest("The request couldn't be read. Please check the values and try again.")
  if (rawPrice !== null && rawPrice < 0) errors.price = "The price can't be negative"
  else if (rawPrice !== null && !/^\d{1,8}(\.\d{0,2}0*)?$/.test(String(body.price))) errors.price = 'Use at most 8 digits and 2 decimals'
  const buyUrl = blankToNull(body.buyUrl)
  if (buyUrl && !/^https:\/\//i.test(buyUrl)) errors.buyUrl = 'Enter a web address that starts with https://'
  invalid(errors)
  const isbn = normalizeIsbn(body.isbn)
  const forms = isbn ? (cleanIsbn(isbn) ? isbnForms(isbn) : [isbn]) : []
  if (isbn && db().books.some((o) => o.id !== b.id && o.isbn !== null && forms.includes(o.isbn))) throw conflict('A book with this ISBN is already in the catalogue.')
  const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v))
  b.isbn = isbn
  b.title = String(body.title).trim()
  b.subtitle = blankToNull(body.subtitle)
  b.authors = String(body.authors).split(',').map((a) => a.trim()).filter(Boolean).join(', ')
  b.publisher = blankToNull(body.publisher)
  b.publishedYear = num(body.publishedYear)
  b.genre = blankToNull(body.genre)
  b.language = blankToNull(body.language)
  b.pages = num(body.pages)
  b.description = blankToNull(body.description)
  b.coverUrl = blankToNull(body.coverUrl)
  b.readUrl = blankToNull(body.readUrl)
  b.price = rawPrice ? Math.round(rawPrice * 100) / 100 : null
  b.buyUrl = b.price ? buyUrl : null
  const tags = Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean) : []
  b.tags = tags.length ? tags.join(';') : null
  b.updatedAt = Date.now()
}

function addCopies(book: BookE, count: number, shelf: string | null) {
  const s = db()
  const added: CopyE[] = []
  for (let i = 0; i < count; i++) {
    const c: CopyE = { id: nextId(s.copies), bookId: book.id, barcode: newBarcode(), status: 'AVAILABLE', shelfLocation: shelf, acquiredAt: Date.now() }
    s.copies.push(c)
    added.push(c)
    releaseCopy(c)
  }
  return added
}

// ---------------------------------------------------------------- CSV

const CSV_HEADER = ['isbn', 'title', 'subtitle', 'authors', 'publisher', 'publishedYear', 'genre', 'language', 'pages', 'description', 'coverUrl', 'tags', 'copies', 'readUrl', 'price', 'buyUrl']

function quote(v: unknown) {
  if (v === null || v === undefined) return ''
  let s = String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ } else inQuotes = false
      } else field += ch
    } else if (ch === '"') inQuotes = true
    else if (ch === ',') { row.push(field); field = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += ch
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  return rows.filter((r) => r.some((c) => c.trim()))
}

function exportCsv() {
  const lines = [CSV_HEADER.join(',')]
  for (const b of [...db().books].sort((a, c) => a.title.localeCompare(c.title))) {
    const s = bookSummary(b)
    lines.push([b.isbn, b.title, b.subtitle, b.authors, b.publisher, b.publishedYear, b.genre, b.language, b.pages, b.description, b.coverUrl, b.tags, s.totalCopies, b.readUrl, b.price == null ? '' : b.price.toFixed(2), b.buyUrl].map(quote).join(','))
  }
  return '﻿' + lines.join('\r\n') + '\r\n'
}

function importCsv(text: string, actor: UserE, dryRun = false) {
  const rows = parseCsv(text.replace(/^﻿/, ''))
  if (!rows.length) throw badRequest('The file is empty.')
  const header = rows[0].map((h) => h.trim())
  const col = (name: string) => header.findIndex((h) => h.toLowerCase() === name.toLowerCase())
  if (col('title') < 0 || col('authors') < 0) throw badRequest('The file needs at least a title and an authors column.')
  let imported = 0
  let skipped = 0
  const errors: string[] = []
  const s = db()
  const before = { books: s.books.length, copies: s.copies.length }
  rows.slice(1).forEach((r, i) => {
    const get = (name: string) => { const c = col(name); return c >= 0 ? (r[c] ?? '').trim() : '' }
    const line = i + 2
    try {
      const isbn = normalizeIsbn(get('isbn'))
      if (isbn && s.books.some((b) => b.isbn === isbn)) throw new Error('a book with this ISBN is already in the catalogue')
      const b = { id: nextId(s.books), loanCount: 0, ratingAvg: 0, ratingCount: 0, createdAt: Date.now() } as BookE
      applyBook(b, {
        isbn, title: get('title'), subtitle: get('subtitle'), authors: get('authors'), publisher: get('publisher'),
        publishedYear: get('publishedYear') || null, genre: get('genre'), language: get('language'), pages: get('pages') || null,
        description: get('description'), coverUrl: get('coverUrl'), tags: get('tags').split(';'), readUrl: get('readUrl'), price: get('price'), buyUrl: get('buyUrl'),
      })
      s.books.push(b)
      addCopies(b, Math.max(0, Math.min(50, Number(get('copies') || 1) || 0)), null)
      imported++
    } catch (e) {
      skipped++
      const msg = e instanceof HttpError && e.fieldErrors ? Object.values(e.fieldErrors).join(', ') : (e as Error).message
      if (errors.length < 50) errors.push(`Row ${line}: ${msg}`)
    }
  })
  if (dryRun) {
    // Only checking: put the catalogue back as it was.
    s.books.length = before.books
    s.copies.length = before.copies
    return { imported, skipped, errors, dryRun: true }
  }
  record(actor, 'IMPORT', `imported ${imported} ${imported === 1 ? 'book' : 'books'} from a CSV file`)
  return { imported, skipped, errors }
}

// ---------------------------------------------------------------- dashboard

const dayKey = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(new Date(t))

function dashboard() {
  const s = db()
  const now = Date.now()
  const today = dayKey(now)
  const active = s.loans.filter((l) => l.status === 'ACTIVE')
  const days: { date: string; checkouts: number; returns: number }[] = []
  for (let i = 29; i >= 0; i--) days.push({ date: dayKey(now - i * DAY), checkouts: 0, returns: 0 })
  const byDate = new Map(days.map((d) => [d.date, d]))
  for (const l of s.loans) {
    const c = byDate.get(dayKey(l.checkedOutAt))
    if (c) c.checkouts++
    if (l.status === 'RETURNED' && l.returnedAt) {
      const r = byDate.get(dayKey(l.returnedAt))
      if (r) r.returns++
    }
  }
  const counts = new Map<number, number>()
  for (const l of s.loans.filter((l) => l.checkedOutAt > now - 90 * DAY)) {
    const bookId = copyById(l.copyId)!.bookId
    counts.set(bookId, (counts.get(bookId) ?? 0) + 1)
  }
  const popularBooks = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, loans]) => {
    const b = bookById(id)!
    return { bookId: b.id, title: b.title, authors: b.authors, coverUrl: b.coverUrl, loans }
  })
  const recentActivity = s.activities.filter((a) => OPERATIONAL.has(a.action))
    .sort((a, b) => b.createdAt - a.createdAt || b.id - a.id).slice(0, 15).map(activityDto)
  return {
    totals: {
      titles: s.books.length,
      copies: s.copies.filter((c) => c.status !== 'LOST' && c.status !== 'WITHDRAWN').length,
      availableCopies: s.copies.filter((c) => c.status === 'AVAILABLE').length,
      members: s.users.filter((u) => u.role === 'MEMBER').length,
      activeLoans: active.length,
      titlesOnLoan: new Set(active.map((l) => copyById(l.copyId)!.bookId)).size,
      overdueLoans: active.filter((l) => l.dueAt < now).length,
      dueToday: active.filter((l) => l.dueAt >= now && dayKey(l.dueAt) === today).length,
      holdsWaiting: s.holds.filter((h) => h.status === 'WAITING').length,
      holdsReady: s.holds.filter((h) => h.status === 'READY').length,
      outstandingFines: money(s.fines.filter((f) => f.status === 'UNPAID').reduce((a, f) => a + fineBalance(f), 0)),
    },
    loansByDay: days,
    popularBooks,
    genreBreakdown: genres(),
    recentActivity,
  }
}

function genres() {
  const counts = new Map<string, number>()
  for (const b of db().books) if (b.genre) counts.set(b.genre, (counts.get(b.genre) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([genre, count]) => ({ genre, count }))
}

// The staff overview's charts and activity feed, counted the way the real server counts them.

const ACTIVITY_GROUPS: Record<string, string[]> = {
  circulation: ['CHECKOUT', 'RETURN', 'RENEW', 'LOST'],
  reservations: ['HOLD_PLACED', 'HOLD_CANCELLED', 'HOLD_EXPIRED'],
  members: ['REGISTER', 'REGISTERED', 'MEMBER_ADDED', 'MEMBER_CREATED', 'MEMBER_SUSPENDED', 'MEMBER_REACTIVATED'],
  fines: ['FINE_ADDED', 'FINE_PAID', 'FINE_WAIVED'],
  inventory: ['BOOK_ADDED', 'BOOK_IMPORTED', 'BOOK_UPDATED', 'BOOK_DELETED', 'COPIES_ADDED', 'COPY_STATUS', 'COPY_DELETED', 'COVER_UPLOADED', 'IMPORT', 'BULK_EDIT'],
}
const OPERATIONAL = new Set(Object.values(ACTIVITY_GROUPS).flat())
const COPY_STATUSES = ['AVAILABLE', 'ON_LOAN', 'ON_HOLD_SHELF', 'DAMAGED', 'LOST', 'WITHDRAWN']

const activityDto = (a: ActivityE) => ({
  id: a.id, actorName: a.actorName, action: a.action, details: a.details, createdAt: iso(a.createdAt),
  entityType: a.entityType ?? null, entityId: a.entityId ?? null,
})

/** Links the sample activity to its book, which the sample data leaves out. */
function linkSeedActivities(rows: ActivityE[], books: BookE[]): ActivityE[] {
  const byTitle = new Map(books.map((b) => [b.title, b.id]))
  return rows.map((a) => {
    const m = /^checked (?:out|in) (.+) (?:to|from) /.exec(a.details)
    const id = m ? byTitle.get(m[1]) : undefined
    return id === undefined ? a : { ...a, entityType: 'BOOK' as const, entityId: id }
  })
}

const addDate = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10)

/** The instant a calendar date starts in the library's time zone. */
function zoneStart(date: string): number {
  const guess = Date.parse(`${date}T00:00:00Z`)
  const offset = (t: number) => {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
      .formatToParts(new Date(t))
    const g = (k: string) => Number(p.find((x) => x.type === k)!.value)
    return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - Math.floor(t / 1000) * 1000
  }
  const first = guess - offset(guess)
  return guess - offset(first)
}

function monthStart(date: string, move: number) {
  const [y, m] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + move, 1)).toISOString().slice(0, 10)
}

function slotOf(bounds: number[], t: number) {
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

function readDate(v: string | null, name: string) {
  if (v === null || v.trim() === '') return null
  const d = v.trim()
  const t = new Date(`${d}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== d) {
    throw badRequest(`Use a date like 2026-01-31 for the ${name} date.`)
  }
  return d
}

function dashboardAnalytics(q: Q) {
  const s = db()
  const now = Date.now()
  const today = dayKey(now)
  let to = readDate(q.get('to'), 'end') ?? today
  if (to > today) to = today
  const from = readDate(q.get('from'), 'start') ?? addDate(to, -29)
  if (from > to) throw badRequest('The start date must be on or before the end date.')
  if ((Date.parse(to) - Date.parse(from)) / DAY + 1 > 366) throw badRequest('Pick a range of up to one year.')
  const rawGenre = (q.get('genre') ?? '').trim()
  if (rawGenre.length > 60) throw badRequest('Pick a genre from the list.')
  const genre = rawGenre === '' ? null : rawGenre

  const dates: string[] = []
  for (let d = from; d <= to; d = addDate(d, 1)) dates.push(d)
  const dayBounds = [...dates, addDate(to, 1)].map(zoneStart)
  const monthKeys = Array.from({ length: 12 }, (_, i) => monthStart(to, i - 11))
  const monthBounds = [...monthKeys, monthStart(to, 1)].map(zoneStart)
  const start = dayBounds[0]
  const end = dayBounds[dayBounds.length - 1]
  const bookOfCopy = (copyId: number) => bookById(copyById(copyId)!.bookId)!
  const inGenre = (b: BookE) => genre === null || b.genre === genre

  const days = dates.map(() => ({ checkouts: 0, returns: 0, overdue: 0, holdsPlaced: 0 }))
  const months = monthKeys.map(() => ({ checkouts: 0, returns: 0 }))
  const ends = dayBounds.slice(1).map((e) => Math.min(e, now))
  const inRange = s.loans.filter((l) => inGenre(bookOfCopy(l.copyId)))
  for (const l of inRange) {
    const di = slotOf(dayBounds, l.checkedOutAt)
    if (di >= 0) days[di].checkouts++
    const mi = slotOf(monthBounds, l.checkedOutAt)
    if (mi >= 0) months[mi].checkouts++
    if (l.status === 'RETURNED' && l.returnedAt !== null) {
      const dr = slotOf(dayBounds, l.returnedAt)
      if (dr >= 0) days[dr].returns++
      const mr = slotOf(monthBounds, l.returnedAt)
      if (mr >= 0) months[mr].returns++
    }
    for (let i = 0; i < ends.length; i++) {
      const e = ends[i]
      if (l.checkedOutAt < e && l.dueAt < e && (l.returnedAt === null || l.returnedAt >= e)) days[i].overdue++
    }
  }
  for (const h of s.holds) {
    if (!inGenre(bookById(h.bookId)!)) continue
    const i = slotOf(dayBounds, h.placedAt)
    if (i >= 0) days[i].holdsPlaced++
  }

  const periodLoans = inRange.filter((l) => l.checkedOutAt >= start && l.checkedOutAt < end)
  const top = <K,>(keys: K[], n: number, tie: (k: K) => number) => {
    const counts = new Map<K, number>()
    for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || tie(a[0]) - tie(b[0])).slice(0, n)
  }
  const popularBooks = top(periodLoans.map((l) => bookOfCopy(l.copyId).id), 10, (id) => id).map(([id, loans]) => {
    const b = bookById(id)!
    return { bookId: b.id, title: b.title, authors: b.authors, coverUrl: b.coverUrl, loans }
  })
  const activeMembers = top(periodLoans.map((l) => l.memberId), 5, (id) => id)
    .map(([id, loans]) => ({ memberId: id, name: userById(id)!.fullName, loans }))
  const genreLoans = new Map<string, number>()
  for (const l of s.loans) {
    if (l.checkedOutAt < start || l.checkedOutAt >= end) continue
    const g = bookOfCopy(l.copyId).genre
    if (g) genreLoans.set(g, (genreLoans.get(g) ?? 0) + 1)
  }
  const genreList = genres().map(({ genre: g, count }) => ({ genre: g, titles: count, checkouts: genreLoans.get(g) ?? 0 }))
    .sort((a, b) => b.titles - a.titles || a.genre.localeCompare(b.genre))
  const statusCount = new Map<string, number>()
  for (const c of s.copies) {
    if (!inGenre(bookById(c.bookId)!)) continue
    statusCount.set(c.status, (statusCount.get(c.status) ?? 0) + 1)
  }
  const waiting = s.holds.filter((h) => h.status === 'WAITING' && inGenre(bookById(h.bookId)!))
  const holdDemand = top(waiting.map((h) => h.bookId), 5, (id) => id).map(([id, n]) => {
    const b = bookById(id)!
    return {
      bookId: b.id, title: b.title, authors: b.authors, coverUrl: b.coverUrl, waiting: n,
      availableCopies: s.copies.filter((c) => c.bookId === id && c.status === 'AVAILABLE').length,
    }
  })
  const sum = (k: 'checkouts' | 'returns' | 'holdsPlaced') => days.reduce((a, d) => a + d[k], 0)
  return {
    from,
    to,
    genre,
    summary: {
      checkouts: sum('checkouts'),
      returns: sum('returns'),
      holdsPlaced: sum('holdsPlaced'),
      newMembers: s.users.filter((u) => u.role === 'MEMBER' && u.createdAt >= start && u.createdAt < end).length,
    },
    days: dates.map((date, i) => ({ date, ...days[i] })),
    months: monthKeys.map((d, i) => ({ month: d.slice(0, 7), ...months[i] })),
    popularBooks,
    activeMembers,
    genres: genreList,
    inventory: COPY_STATUSES.map((status) => ({ status, count: statusCount.get(status) ?? 0 })),
    holdDemand,
  }
}

function dashboardActivity(q: Q) {
  const group = (q.get('category') ?? 'all').trim()
  const actions = group === 'all' ? OPERATIONAL : Object.hasOwn(ACTIVITY_GROUPS, group) ? new Set(ACTIVITY_GROUPS[group]) : null
  if (!actions) throw badRequest('Pick one of the activity filters.')
  const raw = q.get('limit')
  const limit = Math.min(Math.max(raw && /^\d+$/.test(raw) ? Number(raw) : 20, 1), 50)
  return db().activities.filter((a) => actions.has(a.action))
    .sort((a, b) => b.createdAt - a.createdAt || b.id - a.id).slice(0, limit).map(activityDto)
}

// ---------------------------------------------------------------- routing

type Q = URLSearchParams
type Body = Record<string, unknown>
interface Ctx { method: string; path: string; q: Q; body: Body; form: FormData | null; viewer: UserE | null }

function requireViewer(ctx: Ctx) {
  if (!ctx.viewer) throw new HttpError(401, 'Please sign in.')
  return ctx.viewer
}
function requireStaff(ctx: Ctx) {
  const v = requireViewer(ctx)
  if (!isStaff(v)) throw forbidden()
  return v
}
function requireAdmin(ctx: Ctx) {
  const v = requireViewer(ctx)
  if (v.role !== 'ADMIN') throw forbidden()
  return v
}

type Handler = (ctx: Ctx, id: number, raw: string) => unknown | Promise<unknown>
const routes: [string, RegExp, Handler][] = []
const on = (method: string, pattern: string, h: Handler) =>
  routes.push([method, new RegExp('^' + pattern.replace(':id', '(\\d+)').replace(':s', '([^/]+)') + '$'), h])

const NO_CONTENT = Symbol('no content')
const CREATED = Symbol('created')
const created = (body: unknown) => ({ [CREATED]: true, body })

// auth
on('POST', '/auth/login', (ctx) => {
  const email = lower(String(ctx.body.email ?? '').trim())
  const u = db().users.find((x) => x.email === email)
  if (!u || db().passwords[email] !== ctx.body.password) throw new HttpError(401, "That email and password don't match an account.")
  if (u.status !== 'ACTIVE') throw forbidden('This account is suspended. Please contact the library.')
  return authResponse(u)
})
on('POST', '/auth/register', (ctx) => {
  if (db().settings.allowRegistration === false) throw forbidden('New sign-ups are closed right now. Please ask the library for an account.')
  const u = createUser(ctx.body, 'MEMBER')
  record(u, 'REGISTER', 'joined the library', { type: 'MEMBER', id: u.id })
  return created(authResponse(u))
})
on('GET', '/auth/me', (ctx) => userDto(requireViewer(ctx)))
on('PUT', '/auth/me', (ctx) => {
  const v = requireViewer(ctx)
  const name = blankToNull(ctx.body.fullName)
  invalid(name ? {} : { fullName: 'Enter your name' })
  v.fullName = name!
  v.phone = blankToNull(ctx.body.phone)
  return userDto(v)
})
on('POST', '/auth/me/password', (ctx) => {
  const v = requireViewer(ctx)
  const next = String(ctx.body.newPassword ?? '')
  invalid(next.length >= 8 ? {} : { newPassword: 'Use at least 8 characters' })
  if (db().passwords[v.email] !== ctx.body.currentPassword) throw badRequest("Your current password isn't right.")
  db().passwords[v.email] = next
  return NO_CONTENT
})

// books
const titleOrder = new Intl.Collator('en')
on('GET', '/books', (ctx) => {
  const { q } = ctx
  let rows = [...db().books]
  const text = q.get('q')?.trim().toLowerCase()
  if (text) {
    for (const word of text.split(/\s+/)) {
      rows = rows.filter((b) => [b.title, b.authors, b.subtitle, b.isbn, b.tags].some((f) => lower(f).includes(word)))
    }
  }
  const genre = q.get('genre')?.trim().toLowerCase()
  if (genre) rows = rows.filter((b) => lower(b.genre) === genre)
  const language = q.get('language')?.trim().toLowerCase()
  if (language) rows = rows.filter((b) => lower(b.language) === language)
  const from = q.get('yearFrom')
  if (from) rows = rows.filter((b) => b.publishedYear != null && b.publishedYear >= Number(from))
  const to = q.get('yearTo')
  if (to) rows = rows.filter((b) => b.publishedYear != null && b.publishedYear <= Number(to))
  if (q.get('available') === 'true') {
    const onShelf = new Set(db().copies.filter((c) => c.status === 'AVAILABLE').map((c) => c.bookId))
    rows = rows.filter((b) => onShelf.has(b.id))
  }
  const paid = q.get('paid')
  if (paid && paid !== 'true' && paid !== 'false') throw badRequest("The request couldn't be read. Please check the values and try again.")
  if (paid === 'true') rows = rows.filter((b) => b.price != null)
  if (paid === 'false') rows = rows.filter((b) => b.price == null)
  const byTitle = (a: BookE, b: BookE) => titleOrder.compare(a.title, b.title)
  const sorts: Record<string, (a: BookE, b: BookE) => number> = {
    title: byTitle,
    newest: (a, b) => (b.publishedYear ?? -1e9) - (a.publishedYear ?? -1e9) || byTitle(a, b),
    popular: (a, b) => b.loanCount - a.loanCount || byTitle(a, b),
    rating: (a, b) => b.ratingAvg - a.ratingAvg || b.ratingCount - a.ratingCount || byTitle(a, b),
    price: (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity) || byTitle(a, b),
    priceDesc: (a, b) => (b.price ?? -Infinity) - (a.price ?? -Infinity) || byTitle(a, b),
  }
  rows.sort(sorts[q.get('sort') ?? ''] ?? ((a, b) => b.createdAt - a.createdAt || b.id - a.id))
  return paginate(rows, q.get('page'), q.get('size'), bookSummary)
})
on('GET', '/books/genres', () => genres())

on('GET', '/isbn/:s', async (ctx, _id, raw) => {
  requireStaff(ctx)
  const isbn = cleanIsbn(decodeURIComponent(raw))
  if (!isbn) {
    throw new HttpError(400, "That isn't a valid ISBN. Check the 10 or 13 digits, including the last one.", {
      isbn: 'Check the digits: this ISBN-10 or ISBN-13 has the wrong check digit or length',
    })
  }
  const forms = isbnForms(isbn)
  const found = db().books.find((b) => b.isbn !== null && forms.includes(b.isbn))
  let metadata
  try {
    metadata = await openLibraryLookup(isbn)
  } catch {
    throw new HttpError(502, "Open Library didn't answer. Try again in a minute, or type the details in.")
  }
  return {
    isbn,
    provider: 'Open Library',
    found: metadata !== null,
    metadata,
    existing: found ? { id: found.id, title: found.title, authors: found.authors } : null,
  }
})
on('GET', '/books/export', (ctx) => {
  requireStaff(ctx)
  return new Response(exportCsv(), { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="shelfwise-catalogue.csv"' } })
})
on('POST', '/books/import', async (ctx) => {
  const v = requireStaff(ctx)
  const file = ctx.form?.get('file')
  if (!(file instanceof Blob)) throw badRequest('Choose a CSV file to import.')
  return importCsv(await file.text(), v, ctx.q.get('dryRun') === 'true')
})
on('GET', '/books/:id', (ctx, id) => bookDetail(requireBook(id), ctx.viewer))
on('GET', '/books/:id/similar', (_ctx, id) => {
  const b = requireBook(id)
  const author = b.authors.split(',')[0].trim().toLowerCase()
  return db().books
    .filter((o) => o.id !== id && ((b.genre && o.genre === b.genre) || lower(o.authors).includes(author)))
    .sort((x, y) => y.loanCount - x.loanCount || y.ratingAvg - x.ratingAvg)
    .slice(0, 6)
    .map(bookSummary)
})
on('POST', '/books', (ctx) => {
  const v = requireStaff(ctx)
  const s = db()
  const b = { id: nextId(s.books), loanCount: 0, ratingAvg: 0, ratingCount: 0, createdAt: Date.now() } as BookE
  applyBook(b, ctx.body)
  s.books.push(b)
  const count = ctx.body.copies == null ? 1 : Math.max(0, Math.min(50, Number(ctx.body.copies)))
  addCopies(b, count, blankToNull(ctx.body.shelfLocation))
  record(v, 'BOOK_ADDED', `added ${b.title} to the catalogue`, { type: 'BOOK', id: b.id })
  return created(bookDetail(b, v))
})
on('PUT', '/books/:id', (ctx, id) => {
  const v = requireStaff(ctx)
  const b = requireBook(id)
  applyBook(b, ctx.body)
  record(v, 'BOOK_UPDATED', `updated ${b.title}`, { type: 'BOOK', id: b.id })
  return bookDetail(b, v)
})
const COVER_KINDS = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
on('POST', '/books/:id/cover', async (ctx, id) => {
  const v = requireStaff(ctx)
  const b = requireBook(id)
  const file = ctx.form?.get('file')
  if (!(file instanceof Blob)) throw badRequest('Choose a picture to upload.')
  if (!COVER_KINDS.includes(file.type)) throw badRequest('Covers must be JPG, PNG, WebP or GIF pictures.')
  if (file.size > 300 * 1024) throw badRequest('In the demo, covers can be up to 300 KB. The full app takes up to 5 MB.')
  b.coverUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(badRequest("Couldn't read that picture."))
    reader.readAsDataURL(file)
  })
  b.updatedAt = Date.now()
  record(v, 'COVER_UPLOADED', `uploaded a new cover for ${b.title}`, { type: 'BOOK', id: b.id })
  return bookDetail(b, v)
})
const FULL_APP_ONLY = 'Book files are stored by the full app, so uploads and downloads work there, not in this demo.'
on('POST', '/books/:id/file', (ctx, id) => {
  requireStaff(ctx)
  requireBook(id)
  throw badRequest(FULL_APP_ONLY)
})
on('GET', '/books/:id/file', (ctx, id) => {
  requireViewer(ctx)
  requireBook(id)
  throw new HttpError(404, 'This book has no file to download.')
})
on('DELETE', '/books/:id/file', (ctx, id) => {
  requireStaff(ctx)
  return bookDetail(requireBook(id), ctx.viewer)
})
on('DELETE', '/books/:id', (ctx, id) => {
  deleteBook(requireBook(id), requireStaff(ctx))
  return NO_CONTENT
})

function deleteBook(b: BookE, v: UserE) {
  const s = db()
  const id = b.id
  const copyIds = new Set(s.copies.filter((c) => c.bookId === id).map((c) => c.id))
  const loans = s.loans.filter((l) => copyIds.has(l.copyId))
  if (loans.some((l) => l.status === 'ACTIVE')) throw conflict('Some copies of this book are on loan. Wait until they are returned.')
  if (loans.length) throw conflict('This book has lending history. Withdraw its copies instead of deleting it.')
  s.holds = s.holds.filter((h) => h.bookId !== id)
  s.reviews = s.reviews.filter((r) => r.bookId !== id)
  s.copies = s.copies.filter((c) => c.bookId !== id)
  s.books = s.books.filter((x) => x.id !== id)
  s.progress = s.progress.filter((p) => p.bookId !== id)
  s.favorites = s.favorites.filter((f) => f.bookId !== id)
  record(v, 'BOOK_DELETED', `removed ${b.title} from the catalogue`)
}
on('POST', '/books/:id/copies', (ctx, id) => {
  const v = requireStaff(ctx)
  const b = requireBook(id)
  const count = Number(ctx.body.count ?? 1)
  invalid(count >= 1 && count <= 50 ? {} : { count: 'Add between 1 and 50 copies' })
  const added = addCopies(b, count, blankToNull(ctx.body.shelfLocation))
  record(v, 'COPIES_ADDED', `added ${count} ${count === 1 ? 'copy' : 'copies'} of ${b.title}`, { type: 'BOOK', id: b.id })
  return created(added.map(copyDto))
})
on('PATCH', '/copies/:id', (ctx, id) => {
  const actor = requireStaff(ctx)
  const c = copyById(id)
  if (!c) throw notFound('Copy')
  const status = ctx.body.status as string | undefined
  if (status && status !== c.status) {
    if (!['AVAILABLE', 'DAMAGED', 'LOST', 'WITHDRAWN'].includes(status)) throw badRequest('Use checkout, return or holds to change that status.')
    if (c.status === 'ON_LOAN') throw conflict('This copy is on loan. Return it or mark the loan lost first.')
    if (c.status === 'ON_HOLD_SHELF') {
      const h = db().holds.find((x) => x.copyId === c.id && x.status === 'READY')
      if (h) { h.status = 'WAITING'; h.copyId = null; h.readyAt = null; h.expiresAt = null }
    }
    c.status = status
    if (status === 'AVAILABLE') releaseCopy(c)
    if (status === 'DAMAGED' || status === 'LOST') {
      const title = bookById(c.bookId)!.title
      alertStaff(status === 'DAMAGED' ? 'STAFF_DAMAGED' : 'STAFF_LOST', `${status === 'DAMAGED' ? 'Marked damaged' : 'Marked lost'}: ${title}`,
        `Copy ${c.barcode} was taken off the shelf.`, `/copies?status=${status}&q=${encodeURIComponent(c.barcode)}`, `${status.toLowerCase()}:${c.id}:${Date.now()}`, actor.id)
    }
  }
  if ('shelfLocation' in ctx.body) c.shelfLocation = blankToNull(ctx.body.shelfLocation)
  if (ctx.body.condition !== undefined && ctx.body.condition !== null) {
    if (!COPY_CONDITIONS.includes(String(ctx.body.condition))) throw badRequest("The request couldn't be read. Please check the values and try again.")
    c.condition = String(ctx.body.condition)
  }
  return copyDto(c)
})

// inventory
const COPY_CONDITIONS = ['NEW', 'GOOD', 'FAIR', 'POOR']
const UNREADABLE = "The request couldn't be read. Please check the values and try again."

function inventoryCopy(c: CopyE) {
  const b = bookById(c.bookId)!
  return {
    ...copyDto(c),
    bookId: b.id, bookTitle: b.title, bookAuthors: b.authors, isbn: b.isbn, genre: b.genre,
    loanCount: db().loans.filter((l) => l.copyId === c.id).length,
  }
}

function filteredCopies(q: URLSearchParams) {
  let rows = db().copies.filter((c) => bookById(c.bookId))
  const text = q.get('q')?.trim().toLowerCase()
  if (text) {
    for (const word of text.split(/\s+/).slice(0, 8)) {
      rows = rows.filter((c) => {
        const b = bookById(c.bookId)!
        return [c.barcode, b.title, b.authors, b.isbn].some((f) => lower(f).includes(word))
      })
    }
  }
  const status = q.get('status')
  if (status) {
    if (!COPY_STATUSES.includes(status)) throw badRequest(UNREADABLE)
    rows = rows.filter((c) => c.status === status)
  }
  const condition = q.get('condition')
  if (condition) {
    if (!COPY_CONDITIONS.includes(condition)) throw badRequest(UNREADABLE)
    rows = rows.filter((c) => (c.condition ?? 'GOOD') === condition)
  }
  const shelf = q.get('shelf')?.trim().toLowerCase()
  if (shelf) rows = rows.filter((c) => lower(c.shelfLocation).includes(shelf))
  const genre = q.get('genre')?.trim().toLowerCase()
  if (genre) rows = rows.filter((c) => lower(bookById(c.bookId)!.genre) === genre)
  return rows
}

on('GET', '/inventory/summary', (ctx) => {
  requireStaff(ctx)
  const s = db()
  const byStatus = Object.fromEntries(COPY_STATUSES.map((k) => [k, 0])) as Record<string, number>
  const byCondition = Object.fromEntries(COPY_CONDITIONS.map((k) => [k, 0])) as Record<string, number>
  for (const c of s.copies) {
    byStatus[c.status] = (byStatus[c.status] ?? 0) + 1
    if (c.status !== 'LOST' && c.status !== 'WITHDRAWN') byCondition[c.condition ?? 'GOOD'] += 1
  }
  return { titles: s.books.length, copies: s.copies.length, byStatus, byCondition }
})
on('GET', '/copies', (ctx) => {
  requireStaff(ctx)
  const rows = filteredCopies(ctx.q)
  const title = (c: CopyE) => bookById(c.bookId)!.title
  const sorts: Record<string, (a: CopyE, b: CopyE) => number> = {
    title: (a, b) => titleOrder.compare(title(a), title(b)) || a.id - b.id,
    barcode: (a, b) => a.barcode.localeCompare(b.barcode) || a.id - b.id,
    shelf: (a, b) => (a.shelfLocation ?? '~').localeCompare(b.shelfLocation ?? '~') || titleOrder.compare(title(a), title(b)),
    newest: (a, b) => b.acquiredAt - a.acquiredAt || b.id - a.id,
    oldest: (a, b) => a.acquiredAt - b.acquiredAt || a.id - b.id,
    status: (a, b) => a.status.localeCompare(b.status) || titleOrder.compare(title(a), title(b)),
  }
  const sort = sorts[ctx.q.get('sort') ?? 'title']
  if (!sort) throw badRequest(UNREADABLE)
  return paginate([...rows].sort(sort), ctx.q.get('page'), ctx.q.get('size') ?? 20, inventoryCopy)
})
on('GET', '/copies/export', (ctx) => {
  requireStaff(ctx)
  const rows = filteredCopies(ctx.q).sort((a, b) => titleOrder.compare(bookById(a.bookId)!.title, bookById(b.bookId)!.title))
  const lines = ['barcode,title,authors,isbn,genre,status,condition,shelfLocation,acquiredAt,timesLent']
  for (const c of rows) {
    const x = inventoryCopy(c)
    lines.push([x.barcode, x.bookTitle, x.bookAuthors, x.isbn, x.genre, x.status, x.condition, x.shelfLocation, x.acquiredAt, x.loanCount].map(quote).join(','))
  }
  return new Response('\ufeff' + lines.join('\r\n') + '\r\n', { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="shelfwise-copies.csv"' } })
})
on('GET', '/copies/:id/loans', (ctx, id) => {
  requireStaff(ctx)
  if (!copyById(id)) throw notFound('Copy')
  return db().loans
    .filter((l) => l.copyId === id)
    .sort((a, b) => b.checkedOutAt - a.checkedOutAt || b.id - a.id)
    .slice(0, 100)
    .map((l) => {
      const m = userById(l.memberId)
      return {
        id: l.id, memberId: l.memberId, memberName: m?.fullName ?? 'Former member', memberCard: m?.cardNumber ?? '',
        checkedOutAt: iso(l.checkedOutAt), dueAt: iso(l.dueAt), returnedAt: iso(l.returnedAt), status: l.status, returnCondition: l.returnCondition ?? null,
      }
    })
})
on('POST', '/copies/bulk', (ctx) => {
  const actor = requireStaff(ctx)
  const raw = ctx.body.ids
  if (!Array.isArray(raw) || raw.some((x) => typeof x !== 'number' || !Number.isInteger(x) || x < 1)) throw badRequest(UNREADABLE)
  const ids = [...new Set(raw as number[])]
  const status = ctx.body.status as string | undefined
  const condition = ctx.body.condition as string | undefined
  if (status && !['AVAILABLE', 'DAMAGED', 'WITHDRAWN'].includes(status)) throw badRequest(UNREADABLE)
  if (condition && !COPY_CONDITIONS.includes(condition)) throw badRequest(UNREADABLE)
  const shelf = blankToNull(ctx.body.shelfLocation)
  const clearShelf = ctx.body.clearShelf === true
  if (ids.length === 0) invalid({ ids: 'Choose at least one copy' })
  if (ids.length > 200) invalid({ ids: 'Change at most 200 copies at once' })
  if (!status && !condition && !shelf && !clearShelf) invalid({ ids: 'Choose a change to make' })
  const copies = ids.map((i) => copyById(i))
  if (copies.some((c) => !c)) throw notFound('Copy')
  const list = copies as CopyE[]
  if (status) {
    const onLoan = list.filter((c) => c.status === 'ON_LOAN')
    if (onLoan.length) {
      const one = onLoan.length === 1
      throw conflict(`${one ? 'Copy' : 'Copies'} ${onLoan.slice(0, 5).map((c) => c.barcode).join(', ')}${onLoan.length > 5 ? ' and more' : ''} ${one ? 'is' : 'are'} on loan. Return ${one ? 'it' : 'them'} first, or leave ${one ? 'it' : 'them'} out of the selection.`)
    }
  }
  const damaged: string[] = []
  for (const c of list) {
    if (status && status !== c.status) {
      if (c.status === 'ON_HOLD_SHELF') {
        const h = db().holds.find((x) => x.copyId === c.id && x.status === 'READY')
        if (h) { h.status = 'WAITING'; h.copyId = null; h.readyAt = null; h.expiresAt = null }
      }
      c.status = status
      if (status === 'AVAILABLE') releaseCopy(c)
      if (status === 'DAMAGED') damaged.push(c.barcode)
    }
    if (shelf || clearShelf) c.shelfLocation = clearShelf ? null : shelf
    if (condition) c.condition = condition
  }
  if (damaged.length > 0) {
    alertStaff('STAFF_DAMAGED', damaged.length === 1 ? `Copy ${damaged[0]} marked damaged` : `${damaged.length} copies marked damaged`,
      `${damaged.slice(0, 5).join(', ')}${damaged.length > 5 ? ' and more' : ''} ${damaged.length === 1 ? 'was' : 'were'} taken off the shelf.`,
      '/copies?status=DAMAGED', `damaged:bulk:${damaged[0]}:${Date.now()}`, actor.id)
  }
  const parts = [status && `marked as ${status.toLowerCase()}`, (shelf || clearShelf) && (clearShelf ? 'shelf cleared' : `moved to shelf ${shelf}`), condition && `noted as in ${condition.toLowerCase()} condition`].filter(Boolean)
  record(actor, 'COPIES_UPDATED', `updated ${list.length} ${list.length === 1 ? 'copy' : 'copies'}: ${parts.join(', ')}`)
  return { updated: list.length }
})
on('DELETE', '/copies/:id', (ctx, id) => {
  requireStaff(ctx)
  const s = db()
  const c = copyById(id)
  if (!c) throw notFound('Copy')
  if (c.status === 'ON_LOAN') throw conflict('This copy is on loan.')
  if (s.loans.some((l) => l.copyId === id)) throw conflict('This copy has lending history. Mark it withdrawn instead.')
  s.copies = s.copies.filter((x) => x.id !== id)
  return NO_CONTENT
})
on('GET', '/books/:id/reviews', (ctx, id) => {
  requireBook(id)
  return db().reviews.filter((r) => r.bookId === id).sort((a, b) => b.createdAt - a.createdAt).map((r) => reviewDto(r, ctx.viewer))
})
on('POST', '/books/:id/reviews', (ctx, id) => {
  const v = requireViewer(ctx)
  const b = requireBook(id)
  const rating = Number(ctx.body.rating)
  invalid(Number.isInteger(rating) && rating >= 1 && rating <= 5 ? {} : { rating: 'Choose 1 to 5 stars' })
  const s = db()
  let r = s.reviews.find((x) => x.bookId === id && x.memberId === v.id)
  if (r) {
    r.rating = rating
    r.comment = blankToNull(ctx.body.comment)
    r.createdAt = Date.now()
  } else {
    r = { id: nextId(s.reviews), bookId: id, memberId: v.id, rating, comment: blankToNull(ctx.body.comment), createdAt: Date.now() }
    s.reviews.push(r)
  }
  refreshRating(b.id)
  return reviewDto(r, v)
})
on('DELETE', '/reviews/:id', (ctx, id) => {
  const v = requireViewer(ctx)
  const s = db()
  const r = s.reviews.find((x) => x.id === id)
  if (!r) throw notFound('Review')
  if (!isStaff(v) && r.memberId !== v.id) throw forbidden('You can only delete your own review.')
  s.reviews = s.reviews.filter((x) => x.id !== id)
  refreshRating(r.bookId)
  return NO_CONTENT
})

// users
on('GET', '/users', (ctx) => {
  requireStaff(ctx)
  const text = ctx.q.get('q')?.trim().toLowerCase()
  const role = ctx.q.get('role')
  const status = ctx.q.get('status')
  const standing = ctx.q.get('standing')
  const sort = ctx.q.get('sort') || 'name'
  if ((standing && !['loans', 'overdue', 'fines'].includes(standing)) || !['name', 'newest', 'oldest', 'loans', 'overdue', 'fines'].includes(sort)) {
    throw badRequest("The request couldn't be read. Please check the values and try again.")
  }
  const rows = db().users
    .filter((u) => !text || [u.fullName, u.email, u.cardNumber].some((f) => f.toLowerCase().includes(text)))
    .filter((u) => !role || u.role === role)
    .filter((u) => !status || u.status === status)
    .map((u) => ({ u, d: userDto(u) }))
    .filter(({ d }) => !standing || (standing === 'loans' ? d.activeLoans > 0 : standing === 'overdue' ? d.overdueLoans > 0 : d.outstandingFines > 0))
  const byName = (a: { u: UserE }, b: { u: UserE }) => a.u.fullName.localeCompare(b.u.fullName) || a.u.id - b.u.id
  const order: Record<string, (a: { u: UserE; d: ReturnType<typeof userDto> }, b: { u: UserE; d: ReturnType<typeof userDto> }) => number> = {
    name: byName,
    newest: (a, b) => b.u.createdAt - a.u.createdAt || b.u.id - a.u.id,
    oldest: (a, b) => a.u.createdAt - b.u.createdAt || a.u.id - b.u.id,
    loans: (a, b) => b.d.activeLoans - a.d.activeLoans || byName(a, b),
    overdue: (a, b) => b.d.overdueLoans - a.d.overdueLoans || byName(a, b),
    fines: (a, b) => b.d.outstandingFines - a.d.outstandingFines || byName(a, b),
  }
  rows.sort(order[sort])
  return paginate(rows, ctx.q.get('page'), ctx.q.get('size'), (r) => r.d)
})
on('GET', '/users/by-card/:s', (ctx, _id, card) => {
  requireStaff(ctx)
  const u = db().users.find((x) => x.cardNumber.toLowerCase() === decodeURIComponent(card).trim().toLowerCase())
  if (!u) throw new HttpError(404, 'No member has this card number.')
  return userDto(u)
})
on('GET', '/users/:id', (ctx, id) => {
  requireStaff(ctx)
  return userDto(requireUser(id))
})
on('POST', '/users', (ctx) => {
  const v = requireStaff(ctx)
  const role = (ctx.body.role as Role) || 'MEMBER'
  if (role !== 'MEMBER' && v.role !== 'ADMIN') throw forbidden('Only an admin can create staff accounts.')
  const u = createUser(ctx.body, role)
  record(v, 'MEMBER_ADDED', `added ${u.fullName} as a ${role.toLowerCase()}`, { type: 'MEMBER', id: u.id })
  return created(userDto(u))
})
on('PUT', '/users/:id', (ctx, id) => {
  const v = requireStaff(ctx)
  const u = requireUser(id)
  const name = blankToNull(ctx.body.fullName)
  invalid(name ? {} : { fullName: 'Enter a name' })
  const role = ctx.body.role as Role | undefined
  if (role && role !== u.role) {
    if (v.role !== 'ADMIN') throw forbidden('Only an admin can change roles.')
    if (u.id === v.id) throw conflict("You can't change your own role.")
    if (u.role === 'ADMIN' && db().users.filter((x) => x.role === 'ADMIN').length <= 1) throw conflict('The library needs at least one admin.')
  }
  if (isStaff(u) && v.role !== 'ADMIN' && u.id !== v.id) throw forbidden('Only an admin can edit staff accounts.')
  const status = ctx.body.status as UserE['status'] | undefined
  if (status === 'SUSPENDED' && u.id === v.id) throw conflict("You can't suspend your own account.")
  if (status && status !== u.status) {
    record(v, status === 'SUSPENDED' ? 'MEMBER_SUSPENDED' : 'MEMBER_REACTIVATED', `${status === 'SUSPENDED' ? 'suspended' : 'reactivated'} ${name!}`, { type: 'MEMBER', id: u.id })
  }
  const changed = [name !== u.fullName ? 'name' : null, (blankToNull(ctx.body.phone) ?? null) !== (u.phone ?? null) ? 'phone number' : null].filter(Boolean)
  if (changed.length) record(v, 'MEMBER_UPDATED', `changed the ${changed.join(' and ')} of ${name!}`, { type: 'MEMBER', id: u.id })
  if (role && role !== u.role) record(v, 'MEMBER_ROLE', `made ${name!} ${role === 'ADMIN' ? 'an admin' : `a ${role.toLowerCase()}`}`, { type: 'MEMBER', id: u.id })
  u.fullName = name!
  u.phone = blankToNull(ctx.body.phone)
  if (status) u.status = status
  if (role) u.role = role
  return userDto(u)
})
on('GET', '/users/:id/eligibility', (ctx, id) => {
  requireStaff(ctx)
  const u = requireUser(id)
  const s = db().settings
  const now = Date.now()
  const active = db().loans.filter((l) => l.memberId === u.id && l.status === 'ACTIVE')
  const problems: string[] = []
  const block = borrowProblem(u)
  if (block) problems.push(block)
  if (active.length >= s.maxActiveLoans) problems.push(`${u.fullName} already has ${active.length} books out, the most allowed.`)
  return {
    canBorrow: problems.length === 0,
    problems,
    activeLoans: active.length,
    maxActiveLoans: s.maxActiveLoans,
    loansLeft: Math.max(0, s.maxActiveLoans - active.length),
    overdueLoans: active.filter((l) => l.dueAt < now).length,
    outstandingFines: unpaidTotal(u.id),
    fineBlockThreshold: s.fineBlockThreshold > 0 ? s.fineBlockThreshold : null,
    loanDays: s.loanDays,
    maxRenewals: s.maxRenewals,
  }
})
on('GET', '/users/:id/activity', (ctx, id) => {
  requireStaff(ctx)
  const u = requireUser(id)
  const limit = Math.min(Math.max(Number(ctx.q.get('limit') ?? 50) || 50, 1), 100)
  return db().activities
    .filter((a) => (a.entityType === 'MEMBER' && a.entityId === u.id) || a.actorId === u.id)
    .sort((a, b) => b.createdAt - a.createdAt || b.id - a.id)
    .slice(0, limit)
    .map(activityDto)
})
function changeStatus(ctx: Ctx, id: number, status: UserE['status']) {
  const v = requireStaff(ctx)
  const u = requireUser(id)
  const reason = blankToNull(ctx.body.reason)
  if (reason && reason.length > 200) invalid({ reason: 'Keep the reason under 200 characters' })
  if (u.id === v.id) throw conflict("You can't suspend or reactivate your own account.")
  if (isStaff(u) && v.role !== 'ADMIN') throw forbidden('Only an admin can suspend or reactivate staff accounts.')
  if (u.status === status) throw conflict(status === 'SUSPENDED' ? 'This account is already suspended.' : 'This account is already active.')
  u.status = status
  const what = `${status === 'SUSPENDED' ? 'suspended' : 'reactivated'} ${u.fullName}${reason ? `: ${reason}` : ''}`
  record(v, status === 'SUSPENDED' ? 'MEMBER_SUSPENDED' : 'MEMBER_REACTIVATED', what, { type: 'MEMBER', id: u.id })
  return userDto(u)
}
on('POST', '/users/:id/suspend', (ctx, id) => changeStatus(ctx, id, 'SUSPENDED'))
on('POST', '/users/:id/reactivate', (ctx, id) => changeStatus(ctx, id, 'ACTIVE'))
on('DELETE', '/users/:id', (ctx, id) => {
  const v = requireAdmin(ctx)
  const s = db()
  const u = requireUser(id)
  if (u.id === v.id) throw conflict("You can't delete your own account.")
  if (s.loans.some((l) => l.memberId === id && l.status === 'ACTIVE')) throw conflict('This member still has books on loan.')
  if (unpaidTotal(id) > 0) throw conflict('This member has unpaid fines.')
  if (s.loans.some((l) => l.memberId === id)) throw conflict('This member has lending history. Suspend the account instead.')
  s.users = s.users.filter((x) => x.id !== id)
  s.holds = s.holds.filter((h) => h.memberId !== id)
  s.notifications = s.notifications.filter((n) => n.userId !== id)
  return NO_CONTENT
})

// loans
/** Every librarian who has issued or checked in a loan, for the transaction history's librarian filter. */
on('GET', '/loans/librarians', (ctx) => {
  requireStaff(ctx)
  const ids = new Set<number>()
  for (const l of db().loans) {
    if (l.issuedBy != null) ids.add(l.issuedBy)
    if (l.returnedBy != null) ids.add(l.returnedBy)
  }
  return db()
    .users.filter((u) => ids.has(u.id))
    .map((u) => ({ id: u.id, fullName: u.fullName }))
    .sort((a, b) => lower(a.fullName).localeCompare(lower(b.fullName)) || a.id - b.id)
})
on('GET', '/loans', (ctx) => {
  requireStaff(ctx)
  const now = Date.now()
  const st = (ctx.q.get('status') ?? 'ACTIVE').toUpperCase()
  const memberId = ctx.q.get('memberId')
  const text = ctx.q.get('q')?.trim().toLowerCase()
  let rows = db().loans.filter((l) => {
    if (st === 'OVERDUE') return l.status === 'ACTIVE' && l.dueAt < now
    if (st === 'RETURNED' || st === 'LOST') return l.status === st
    if (st === 'ALL') return true
    return l.status === 'ACTIVE'
  })
  if (memberId) rows = rows.filter((l) => l.memberId === Number(memberId))
  const bookId = ctx.q.get('bookId')
  if (bookId) rows = rows.filter((l) => copyById(l.copyId)!.bookId === Number(bookId))
  const librarianId = ctx.q.get('librarianId')
  if (librarianId) rows = rows.filter((l) => l.issuedBy === Number(librarianId) || l.returnedBy === Number(librarianId))
  const condition = (ctx.q.get('condition') ?? '').toUpperCase()
  if (condition) {
    if (!['GOOD', 'DAMAGED', 'LOST'].includes(condition)) throw badRequest('Choose Good, Damaged or Lost for how the book came back.')
    rows = rows.filter((l) => l.returnCondition === condition)
  }
  const dateOf: Record<string, (l: LoanE) => number | null> = { checkedOut: (l) => l.checkedOutAt, due: (l) => l.dueAt, returned: (l) => l.returnedAt }
  const dates = ctx.q.get('dates') || 'checkedOut'
  if (!Object.hasOwn(dateOf, dates)) throw badRequest('Choose issued, due or returned for the dates.')
  const instant = (v: string | null, label: string) => {
    if (!v) return null
    const t = new Date(v).getTime()
    if (Number.isNaN(t)) throw badRequest(`The ${label} date isn't a date.`)
    return t
  }
  const from = instant(ctx.q.get('from'), 'start')
  const to = instant(ctx.q.get('to'), 'end')
  if (from !== null && to !== null && from > to) throw badRequest('The start date is after the end date.')
  if (from !== null || to !== null) {
    rows = rows.filter((l) => {
      const t = dateOf[dates](l)
      return t !== null && (from === null || t >= from) && (to === null || t < to)
    })
  }
  if (text) {
    // A transaction reference from a receipt (TX-000123) finds that loan.
    const ref = /^tx-?0*(\d{1,12})$/i.exec(text)
    rows = rows.filter((l) => {
      const c = copyById(l.copyId)!
      const m = userById(l.memberId)!
      return (ref !== null && l.id === Number(ref[1])) ||
        [bookById(c.bookId)!.title, m.fullName, c.barcode, m.cardNumber].some((f) => f.toLowerCase().includes(text))
    })
  }
  const sort = ctx.q.get('sort') ?? ''
  const sign = ctx.q.get('dir') === 'asc' ? 1 : -1
  const keyOf: Record<string, (l: LoanE) => number | string | null> = {
    due: (l) => l.dueAt,
    checkedOut: (l) => l.checkedOutAt,
    returned: (l) => l.returnedAt,
    title: (l) => lower(bookById(copyById(l.copyId)!.bookId)!.title),
    member: (l) => lower(userById(l.memberId)!.fullName),
  }
  if (Object.hasOwn(keyOf, sort)) {
    const key = keyOf[sort]
    rows.sort((a, b) => {
      const x = key(a)
      const y = key(b)
      if (x === y) return sign * (a.id - b.id)
      if (x === null) return 1
      if (y === null) return -1
      return sign * (x < y ? -1 : 1)
    })
  } else {
    rows.sort(st === 'ACTIVE' || st === 'OVERDUE' ? (a, b) => a.dueAt - b.dueAt || a.id - b.id : (a, b) => b.checkedOutAt - a.checkedOutAt || b.id - a.id)
  }
  return paginate(rows, ctx.q.get('page'), ctx.q.get('size'), loanDto)
})
/** Finds the member and copy for an issue, the same way for the preview and the checkout. */
function checkoutParties(body: Body) {
  const barcode = blankToNull(body.barcode)
  invalid(barcode ? {} : { barcode: 'Scan or type a barcode' })
  let member: UserE | undefined
  if (body.memberId != null) member = requireUser(Number(body.memberId))
  else if (blankToNull(body.cardNumber)) {
    const card = String(body.cardNumber).trim().toLowerCase()
    member = db().users.find((u) => u.cardNumber.toLowerCase() === card)
    if (!member) throw new HttpError(404, 'No member has this card number.')
  } else throw badRequest('Choose a member or scan their library card.')
  const copy = db().copies.find((c) => c.barcode.toLowerCase() === barcode!.toLowerCase())
  if (!copy) throw new HttpError(404, 'No copy has this barcode.')
  return { member, copy }
}
on('POST', '/loans/checkout/preview', (ctx) => {
  requireStaff(ctx)
  const { member, copy } = checkoutParties(ctx.body)
  const s = db().settings
  const book = bookById(copy.bookId)!
  const u = userDto(member)
  return {
    member: {
      id: u.id, fullName: u.fullName, cardNumber: u.cardNumber, status: u.status, activeLoans: u.activeLoans,
      overdueLoans: u.overdueLoans, outstandingFines: u.outstandingFines,
    },
    copy: {
      id: copy.id, barcode: copy.barcode, status: copy.status, shelfLocation: copy.shelfLocation, bookId: book.id,
      bookTitle: book.title, bookAuthors: book.authors, coverUrl: book.coverUrl,
    },
    dueAt: iso(Date.now() + s.loanDays * DAY),
    loanDays: s.loanDays,
    maxActiveLoans: s.maxActiveLoans,
    fulfilsHold: db().holds.some((h) => h.bookId === book.id && h.memberId === member.id && ACTIVE_HOLD.includes(h.status)),
    problems: lendProblems(member, copy),
  }
})
on('POST', '/loans/checkout', (ctx) => {
  const v = requireStaff(ctx)
  const { member, copy } = checkoutParties(ctx.body)
  return created(loanDto(lend(member, copy, v)))
})
function activeLoanByBarcode(body: Body) {
  const barcode = blankToNull(body.barcode)
  invalid(barcode ? {} : { barcode: 'Scan or type a barcode' })
  const copy = db().copies.find((c) => c.barcode.toLowerCase() === barcode!.toLowerCase())
  if (!copy) throw new HttpError(404, 'No copy has this barcode.')
  const loan = db().loans.find((l) => l.copyId === copy.id && l.status === 'ACTIVE')
  if (!loan) throw conflict("This copy isn't on loan.")
  return loan
}
on('POST', '/loans/return/preview', (ctx) => {
  requireStaff(ctx)
  const loan = activeLoanByBarcode(ctx.body)
  const now = Date.now()
  const bookId = copyById(loan.copyId)!.bookId
  const next = db().holds
    .filter((h) => h.bookId === bookId && h.status === 'WAITING')
    .sort((a, b) => a.placedAt - b.placedAt || a.id - b.id)[0]
  return {
    loan: loanDto(loan),
    daysLate: daysOverdue(loan.dueAt, now),
    overdueFine: overdueFine(loan.dueAt, now),
    nextInLine: next ? userById(next.memberId)!.fullName : null,
  }
})
on('POST', '/loans/return', (ctx) => {
  const v = requireStaff(ctx)
  const opts = returnOptions(ctx.body)
  return doReturn(activeLoanByBarcode(ctx.body), v, opts)
})
const requireLoan = (id: number) => {
  const l = db().loans.find((x) => x.id === id)
  if (!l) throw notFound('Loan')
  return l
}
on('GET', '/loans/:id/renewal', (ctx, id) => {
  const v = requireViewer(ctx)
  const s = db().settings
  const loan = requireLoan(id)
  if (!isStaff(v) && loan.memberId !== v.id) throw notFound('Loan')
  const problems = renewProblems(loan)
  return {
    loan: loanDto(loan),
    eligible: problems.length === 0,
    problems,
    newDueAt: loan.status === 'ACTIVE' ? iso(loan.dueAt + s.renewalDays * DAY) : null,
    renewalDays: s.renewalDays,
    renewalsLeft: Math.max(0, s.maxRenewals - loan.renewals),
    waitingHolds: othersWaiting(loan),
  }
})
on('POST', '/loans/:id/renew', (ctx, id) => {
  const v = requireViewer(ctx)
  const s = db().settings
  const loan = requireLoan(id)
  const own = loan.memberId === v.id
  if (!isStaff(v) && !own) throw notFound('Loan')
  const book = bookById(copyById(loan.copyId)!.bookId)!
  const problems = renewProblems(loan)
  if (problems.length > 0) throw conflict(problems[0])
  const oldDueAt = loan.dueAt
  loan.dueAt += s.renewalDays * DAY
  loan.renewalLog = [...(loan.renewalLog ?? []), { at: Date.now(), by: v.id, oldDueAt, newDueAt: loan.dueAt }]
  loan.renewals++
  loan.dueSoonNotified = false
  record(v, 'RENEW', own ? `renewed ${book.title}` : `renewed ${book.title} for ${userById(loan.memberId)!.fullName}`, { type: 'BOOK', id: book.id })
  return loanDto(loan)
})
on('POST', '/loans/:id/return', (ctx, id) => {
  const v = requireStaff(ctx)
  return doReturn(requireLoan(id), v, returnOptions(ctx.body))
})
on('GET', '/loans/:id', (ctx, id) => {
  const v = requireViewer(ctx)
  const loan = db().loans.find((x) => x.id === id)
  if (!loan || (!isStaff(v) && loan.memberId !== v.id)) throw notFound('Loan')
  return {
    ...loanDto(loan),
    renewalHistory: (loan.renewalLog ?? []).map((r) => ({
      renewedAt: iso(r.at), renewedByName: r.by ? (userById(r.by)?.fullName ?? null) : null, byMember: r.by === loan.memberId, oldDueAt: iso(r.oldDueAt), newDueAt: iso(r.newDueAt),
    })),
    fines: db().fines.filter((f) => f.loanId === loan.id).sort((a, b) => a.createdAt - b.createdAt || a.id - b.id).map(fineDto),
  }
})
on('POST', '/loans/:id/lost', (ctx, id) => {
  const v = requireStaff(ctx)
  const s = db().settings
  const loan = requireLoan(id)
  if (loan.status !== 'ACTIVE') throw conflict('This loan has already ended.')
  const copy = copyById(loan.copyId)!
  const book = bookById(copy.bookId)!
  const member = userById(loan.memberId)!
  loan.status = 'LOST'
  loan.returnedAt = Date.now()
  loan.returnedBy = v.id
  loan.returnCondition = 'LOST'
  copy.status = 'LOST'
  alertStaff('STAFF_LOST', `Marked lost: ${book.title}`, `Copy ${copy.barcode} was marked lost while on loan.`,
    `/copies?status=LOST&q=${encodeURIComponent(copy.barcode)}`, `lost:${copy.id}:${loan.returnedAt}`, v.id)
  if (s.lostItemFee > 0) {
    newFine(member.id, loan.id, s.lostItemFee, 'LOST', `Lost copy ${copy.barcode}`)
    notify(member.id, 'FINE', `Lost item fee for ${book.title}`, `A replacement fee of ${s.lostItemFee.toFixed(2)} ${s.currency} was added.`, '/account')
  }
  record(v, 'LOST', `marked ${book.title} lost by ${member.fullName}`, { type: 'BOOK', id: book.id })
  return loanDto(loan)
})

// holds
on('GET', '/holds', (ctx) => {
  requireStaff(ctx)
  const st = (ctx.q.get('status') ?? '').toUpperCase()
  const statuses = st === 'WAITING' || st === 'READY' ? [st] : st === 'ALL' ? ['WAITING', 'READY', 'FULFILLED', 'CANCELLED', 'EXPIRED'] : ['FULFILLED', 'CANCELLED', 'EXPIRED'].includes(st) ? [st] : ACTIVE_HOLD
  const memberId = ctx.q.get('memberId')
  const q = lower(ctx.q.get('q'))
  const sort = ctx.q.get('sort') || 'queue'
  if (!['queue', 'oldest', 'newest', 'expiring', 'book'].includes(sort)) throw badRequest("The request couldn't be read. Please check the values and try again.")
  const rank = (h: HoldE) => (h.status === 'READY' ? 0 : h.status === 'WAITING' ? 1 : 2)
  const title = (h: HoldE) => bookById(h.bookId)!.title
  const order: Record<string, (a: HoldE, b: HoldE) => number> = {
    queue: (a, b) => rank(a) - rank(b) || a.placedAt - b.placedAt || a.id - b.id,
    oldest: (a, b) => a.placedAt - b.placedAt || a.id - b.id,
    newest: (a, b) => b.placedAt - a.placedAt || b.id - a.id,
    expiring: (a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity) || a.placedAt - b.placedAt || a.id - b.id,
    book: (a, b) => title(a).toLowerCase().localeCompare(title(b).toLowerCase()) || a.placedAt - b.placedAt || a.id - b.id,
  }
  const rows = db().holds
    .filter((h) => statuses.includes(h.status) && (!memberId || h.memberId === Number(memberId)))
    .filter((h) => {
      if (!q) return true
      const b = bookById(h.bookId)!
      const m = userById(h.memberId)!
      return [b.title, b.authors, m.fullName, m.cardNumber].some((f) => lower(f).includes(q))
    })
    .sort(order[sort])
  return paginate(rows, ctx.q.get('page'), ctx.q.get('size'), holdDto)
})
on('GET', '/holds/summary', (ctx) => {
  requireStaff(ctx)
  const now = Date.now()
  const hs = db().holds
  const by = (st: string) => hs.filter((h) => h.status === st).length
  const measured = hs.filter((h) => h.readyAt != null && h.readyAt >= now - 90 * DAY)
  const avg = measured.length ? measured.reduce((t, h) => t + (h.readyAt! - h.placedAt), 0) / measured.length / DAY : null
  return {
    waiting: by('WAITING'),
    ready: by('READY'),
    active: by('WAITING') + by('READY'),
    expiringWithinDay: hs.filter((h) => h.status === 'READY' && h.expiresAt != null && h.expiresAt < now + DAY).length,
    expired: by('EXPIRED'),
    cancelled: by('CANCELLED'),
    fulfilled: by('FULFILLED'),
    averageWaitDays: avg === null ? null : Math.round(avg * 10) / 10,
    waitSample: measured.length,
  }
})
on('POST', '/holds/expire', (ctx) => {
  requireStaff(ctx)
  return { expired: expireHolds() }
})
on('POST', '/holds/:id/ready', (ctx, id) => {
  const v = requireStaff(ctx)
  const s = db()
  const h = s.holds.find((x) => x.id === id)
  if (!h) throw notFound('Hold')
  if (h.status !== 'WAITING') throw conflict(h.status === 'READY' ? 'This hold is already on the hold shelf.' : 'This hold is no longer active.')
  const book = bookById(h.bookId)!
  const ahead = s.holds.filter((o) => o.bookId === h.bookId && o.status === 'WAITING' && (o.placedAt < h.placedAt || (o.placedAt === h.placedAt && o.id < h.id))).length
  if (ahead > 0) throw conflict(`${ahead === 1 ? 'Another member is' : `${ahead} members are`} ahead in the queue for ${book.title}.`)
  const free = s.copies.filter((c) => c.bookId === h.bookId && c.status === 'AVAILABLE').sort((a, b) => a.id - b.id)[0]
  if (!free) throw conflict(`No copy of ${book.title} is on the shelf right now. The hold moves up by itself when one comes back.`)
  makeReady(h, free)
  record(v, 'HOLD_READY', `put ${book.title} on the hold shelf for ${userById(h.memberId)!.fullName}`, { type: 'BOOK', id: book.id })
  return holdDto(h)
})
on('POST', '/holds/:id/cancel', (ctx, id) => {
  const reason = blankToNull(ctx.body.reason)
  if (reason && reason.length > 200) invalid({ reason: 'Keep the reason under 200 characters' })
  cancelHold(ctx, id, reason)
  return holdDto(db().holds.find((x) => x.id === id)!)
})
on('POST', '/holds', (ctx) => {
  const v = requireViewer(ctx)
  const s = db()
  let member = v
  if (ctx.body.memberId != null && Number(ctx.body.memberId) !== v.id) {
    if (!isStaff(v)) throw forbidden('You can only place holds for yourself.')
    member = requireUser(Number(ctx.body.memberId))
  }
  const book = requireBook(Number(ctx.body.bookId))
  const self = member.id === v.id
  checkCanBorrow(member)
  if (s.holds.some((h) => h.bookId === book.id && h.memberId === member.id && ACTIVE_HOLD.includes(h.status))) {
    throw conflict(self ? 'You already have a hold on this book.' : `${member.fullName} already has a hold on this book.`)
  }
  if (s.loans.some((l) => l.memberId === member.id && l.status === 'ACTIVE' && copyById(l.copyId)!.bookId === book.id)) {
    throw conflict(self ? 'You already have this book on loan.' : `${member.fullName} already has this book on loan.`)
  }
  if (!s.copies.some((c) => c.bookId === book.id && c.status !== 'LOST' && c.status !== 'WITHDRAWN')) {
    throw conflict('The library has no copies of this book to reserve.')
  }
  const h: HoldE = { id: nextId(s.holds), bookId: book.id, memberId: member.id, copyId: null, status: 'WAITING', placedAt: Date.now(), readyAt: null, expiresAt: null }
  s.holds.push(h)
  const ahead = s.holds.filter((o) => o.bookId === book.id && o.status === 'WAITING' && o.placedAt < h.placedAt).length
  const free = ahead > 0 ? undefined : s.copies.filter((c) => c.bookId === book.id && c.status === 'AVAILABLE').sort((a, b) => a.id - b.id)[0]
  if (free) makeReady(h, free)
  else {
    notify(member.id, 'HOLD_PLACED', `On hold: ${book.title}`, `You're number ${ahead + 1} in line. We'll let you know when a copy is ready to collect.`, `/books/${book.id}`)
    alertStaff('STAFF_HOLD_REQUEST', `New hold: ${book.title}`, `Card ${member.cardNumber} is number ${ahead + 1} in line.`, '/holds?status=WAITING', `hold:${h.id}`, isStaff(v) ? v.id : null)
  }
  record(v, 'HOLD_PLACED', self ? `placed a hold on ${book.title}` : `placed a hold on ${book.title} for ${member.fullName}`, { type: 'BOOK', id: book.id })
  return created(holdDto(h))
})
on('DELETE', '/holds/:id', (ctx, id) => {
  cancelHold(ctx, id, null)
  return NO_CONTENT
})
function cancelHold(ctx: Ctx, id: number, reason: string | null) {
  const v = requireViewer(ctx)
  const h = db().holds.find((x) => x.id === id)
  if (!h || (!isStaff(v) && h.memberId !== v.id)) throw notFound('Hold')
  if (!ACTIVE_HOLD.includes(h.status)) throw conflict('This hold is no longer active.')
  const copy = h.copyId ? copyById(h.copyId) : undefined
  h.status = 'CANCELLED'
  h.copyId = null
  if (copy) {
    copy.status = 'AVAILABLE'
    releaseCopy(copy)
  }
  const title = bookById(h.bookId)!.title
  const own = h.memberId === v.id
  record(v, 'HOLD_CANCELLED', own ? `cancelled a hold on ${title}` : `cancelled ${userById(h.memberId)!.fullName}'s hold on ${title}${reason ? `: ${reason}` : ''}`, { type: 'BOOK', id: h.bookId })
  if (!own) {
    notify(h.memberId, 'HOLD_CANCELLED', `Hold cancelled: ${title}`,
      reason ? `The library cancelled your hold. Reason: ${reason}` : 'The library cancelled your hold. Ask at the desk if you have questions.', `/books/${h.bookId}`)
  }
}
on('POST', '/holds/:id/checkout', (ctx, id) => {
  const v = requireStaff(ctx)
  const h = db().holds.find((x) => x.id === id)
  if (!h) throw notFound('Hold')
  if (h.status !== 'READY' || !h.copyId) throw conflict("This hold isn't ready for pickup yet.")
  return created(loanDto(lend(userById(h.memberId)!, copyById(h.copyId)!, v)))
})

// fines
const FINE_REASONS = ['OVERDUE', 'LOST', 'DAMAGE', 'OTHER']
const PAYMENT_METHODS = ['CASH', 'CARD', 'TRANSFER', 'OTHER']
const FINE_SORTS: Record<string, (a: FineE, b: FineE) => number> = {
  newest: (a, b) => b.createdAt - a.createdAt || b.id - a.id,
  oldest: (a, b) => a.createdAt - b.createdAt || a.id - b.id,
  largest: (a, b) => (b.amount - (b.paidAmount ?? 0)) - (a.amount - (a.paidAmount ?? 0)) || b.amount - a.amount || b.id - a.id,
  member: (a, b) => lower(userById(a.memberId)!.fullName).localeCompare(lower(userById(b.memberId)!.fullName)) || b.createdAt - a.createdAt,
}
/** A typed amount in hundredths, or null when it isn't a plain amount with at most two decimals. */
function readCents(v: unknown): number | null {
  if (v === undefined || v === null || v === '') return null
  const t = String(v).trim()
  if (!/^-?\d{1,8}(\.\d{1,2}0*)?$/.test(t)) return NaN
  return Math.round(Number(t) * 100)
}
on('GET', '/fines/summary', (ctx) => {
  requireStaff(ctx)
  const today = dayKey(Date.now())
  const to = ctx.q.get('to') || today
  const from = ctx.q.get('from') || dayKey(Date.now() - 29 * DAY)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw badRequest('Use a date like 2026-01-31.')
  if (from > to) throw badRequest('The start date must be on or before the end date.')
  const inRange = (t: number | null) => t != null && dayKey(t) >= from && dayKey(t) <= to
  const s = db()
  const owed = s.fines.filter((f) => f.status === 'UNPAID')
  const sum = (rows: FineE[], by: (f: FineE) => number) => money(rows.reduce((a, f) => a + by(f), 0))
  const legacy = s.fines.filter((f) => f.status === 'PAID' && !(f.paidAmount ?? 0) && inRange(f.resolvedAt))
  const took = s.payments.filter((p) => inRange(p.paidAt))
  const charged = s.fines.filter((f) => inRange(f.createdAt))
  const waived = s.fines.filter((f) => f.status === 'WAIVED' && inRange(f.resolvedAt))
  return {
    from, to,
    outstanding: { count: owed.length, amount: sum(owed, fineBalance) },
    partlyPaid: owed.filter((f) => (f.paidAmount ?? 0) > 0).length,
    outstandingOverdue: sum(owed.filter((f) => f.reason === 'OVERDUE'), fineBalance),
    outstandingLost: sum(owed.filter((f) => f.reason === 'LOST'), fineBalance),
    outstandingOther: sum(owed.filter((f) => f.reason !== 'OVERDUE' && f.reason !== 'LOST'), fineBalance),
    charged: { count: charged.length, amount: sum(charged, (f) => f.amount) },
    collected: { count: took.length + legacy.length, amount: money(took.reduce((a, p) => a + p.amount, 0) + legacy.reduce((a, f) => a + f.amount, 0)) },
    paidInFull: s.fines.filter((f) => f.status === 'PAID' && inRange(f.resolvedAt)).length,
    waived: { count: waived.length, amount: sum(waived, (f) => f.amount - (f.paidAmount ?? 0)) },
  }
})
on('GET', '/fines', (ctx) => {
  requireStaff(ctx)
  const st = (ctx.q.get('status') ?? 'UNPAID').toUpperCase()
  const memberId = ctx.q.get('memberId')
  const reason = (ctx.q.get('reason') ?? '').toUpperCase()
  const q = lower(ctx.q.get('q')).trim()
  const sort = ctx.q.get('sort') || 'newest'
  if (!FINE_SORTS[sort]) throw badRequest('Sort by newest, oldest, largest or member.')
  if (reason && !FINE_REASONS.includes(reason)) throw badRequest('Choose overdue, lost, damage or other.')
  const rows = db().fines
    .filter((f) => st === 'ALL' || f.status === (['UNPAID', 'PAID', 'WAIVED'].includes(st) ? st : 'UNPAID'))
    .filter((f) => !memberId || f.memberId === Number(memberId))
    .filter((f) => !reason || f.reason === reason)
    .filter((f) => {
      if (!q) return true
      const d = fineDto(f)
      return [d.memberName, d.memberCard, d.bookTitle, d.note].some((x) => lower(x).includes(q))
    })
    .sort(FINE_SORTS[sort])
  return paginate(rows, ctx.q.get('page'), ctx.q.get('size'), fineDto)
})
on('GET', '/fines/:id', (ctx, id) => {
  requireStaff(ctx)
  const f = db().fines.find((x) => x.id === id)
  if (!f) throw notFound('Fine')
  return { fine: fineDto(f), payments: db().payments.filter((p) => p.fineId === id).sort((a, b) => a.paidAt - b.paidAt || a.id - b.id).map(paymentDto) }
})
on('POST', '/fines', (ctx) => {
  const v = requireStaff(ctx)
  const amount = Number(ctx.body.amount)
  const errors: Record<string, string> = {}
  if (!(amount > 0)) errors.amount = 'Enter an amount above zero'
  if (!ctx.body.reason) errors.reason = 'Choose a reason'
  if (ctx.body.memberId == null) errors.memberId = 'Choose a member'
  invalid(errors)
  const m = requireUser(Number(ctx.body.memberId))
  if (m.id === v.id) throw forbidden('Another staff member has to add a charge to your own account.')
  const f = newFine(m.id, null, amount, String(ctx.body.reason), blankToNull(ctx.body.note))
  notify(m.id, 'FINE', 'A fine was added to your account', `${f.amount.toFixed(2)} ${db().settings.currency}${f.note ? ': ' + f.note : ''}`, '/account')
  record(v, 'FINE_ADDED', `charged ${m.fullName} ${f.amount.toFixed(2)} ${db().settings.currency}`, { type: 'MEMBER', id: m.id })
  return created(fineDto(f))
})
const findFine = (id: number) => {
  const f = db().fines.find((x) => x.id === id)
  if (!f) throw notFound('Fine')
  return f
}
on('POST', '/fines/:id/pay', (ctx, id) => {
  const v = requireStaff(ctx)
  const f = findFine(id)
  const s = db()
  const key = blankToNull(ctx.body.requestKey)
  if (key) {
    const earlier = s.payments.find((p) => p.requestKey === key)
    if (earlier) {
      if (earlier.fineId !== id) throw conflict('This payment was already used for another fine.')
      return { fine: fineDto(f), payment: paymentDto(earlier) }
    }
  }
  const cents = readCents(ctx.body.amount)
  if (cents !== null && (Number.isNaN(cents) || cents <= 0)) invalid({ amount: 'Enter an amount above zero' })
  const method = ctx.body.method == null || ctx.body.method === '' ? 'CASH' : String(ctx.body.method)
  if (!PAYMENT_METHODS.includes(method)) throw badRequest("The request couldn't be read. Please check the values and try again.")
  if (f.status !== 'UNPAID') throw conflict('This fine is already settled.')
  const owed = Math.round(fineBalance(f) * 100)
  const paying = cents ?? owed
  if (paying > owed) invalid({ amount: `Only ${(owed / 100).toFixed(2)} ${s.settings.currency} is still owed on this fine.` })
  const left = owed - paying
  const p: PaymentE = {
    id: nextId(s.payments), fineId: f.id, memberId: f.memberId, amount: paying / 100, method, reference: blankToNull(ctx.body.reference),
    balanceAfter: left / 100, receivedBy: v.id, requestKey: key, paidAt: Date.now(),
  }
  s.payments.push(p)
  f.paidAmount = money((f.paidAmount ?? 0) + paying / 100)
  const name = userById(f.memberId)!.fullName
  if (left === 0) {
    f.status = 'PAID'
    f.resolvedAt = p.paidAt
    f.resolvedBy = v.id
    record(v, 'FINE_PAID', `took a payment of ${p.amount.toFixed(2)} ${s.settings.currency} from ${name}`, { type: 'MEMBER', id: f.memberId })
  } else {
    record(v, 'FINE_PAID', `took a part payment of ${p.amount.toFixed(2)} ${s.settings.currency} from ${name}, ${p.balanceAfter.toFixed(2)} ${s.settings.currency} still owed`, { type: 'MEMBER', id: f.memberId })
  }
  const card = userById(f.memberId)!.cardNumber
  alertStaff('STAFF_PAYMENT', `Payment taken: ${p.amount.toFixed(2)} ${s.settings.currency}`,
    `Receipt RCPT-${String(p.id).padStart(6, '0')} for card ${card}${left === 0 ? '. The fine is paid.' : `. ${p.balanceAfter.toFixed(2)} ${s.settings.currency} is still owed.`}`,
    `/members/${f.memberId}`, `payment:${p.id}`, v.id)
  return { fine: fineDto(f), payment: paymentDto(p) }
})
on('POST', '/fines/:id/waive', (ctx, id) => {
  const v = requireStaff(ctx)
  const f = findFine(id)
  if (f.status !== 'UNPAID') throw conflict('This fine is already settled.')
  if (f.memberId === v.id) throw forbidden('Another staff member has to waive a fine on your own account.')
  const left = fineBalance(f)
  f.status = 'WAIVED'
  f.resolvedAt = Date.now()
  f.resolvedBy = v.id
  const note = blankToNull(ctx.body.note)
  if (note) f.note = note
  const cur = db().settings.currency
  const part = (f.paidAmount ?? 0) > 0 ? ` (the rest of ${f.amount.toFixed(2)} ${cur})` : ''
  alertStaff('STAFF_PAYMENT', `Fine waived: ${left.toFixed(2)} ${cur}`, `${v.fullName} waived a fine for card ${userById(f.memberId)!.cardNumber}${note ? `: ${note}` : '.'}`,
    `/members/${f.memberId}`, `waived:${f.id}`, v.id)
  record(v, 'FINE_WAIVED', `waived ${left.toFixed(2)} ${cur}${part} for ${userById(f.memberId)!.fullName}${note ? `: ${note}` : ''}`, { type: 'MEMBER', id: f.memberId })
  return fineDto(f)
})
on('GET', '/payments', (ctx) => {
  requireStaff(ctx)
  const memberId = ctx.q.get('memberId')
  const rows = db().payments.filter((p) => !memberId || p.memberId === Number(memberId)).sort((a, b) => b.paidAt - a.paidAt || b.id - a.id)
  return paginate(rows, ctx.q.get('page'), ctx.q.get('size'), paymentDto)
})
on('GET', '/payments/:id', (ctx, id) => {
  const v = requireViewer(ctx)
  const p = db().payments.find((x) => x.id === id)
  if (!p || (!isStaff(v) && p.memberId !== v.id)) throw notFound('Payment')
  return paymentDto(p)
})
on('GET', '/me/payments', (ctx) => {
  const v = requireViewer(ctx)
  return db().payments.filter((p) => p.memberId === v.id).sort((a, b) => b.paidAt - a.paidAt || b.id - a.id).slice(0, 100).map(paymentDto)
})

// me
on('GET', '/me/summary', (ctx) => {
  const v = requireViewer(ctx)
  const s = db()
  const now = Date.now()
  const active = s.loans.filter((l) => l.memberId === v.id && l.status === 'ACTIVE')
  return {
    activeLoans: active.length,
    overdueLoans: active.filter((l) => l.dueAt < now).length,
    holdsReady: s.holds.filter((h) => h.memberId === v.id && h.status === 'READY').length,
    holdsWaiting: s.holds.filter((h) => h.memberId === v.id && h.status === 'WAITING').length,
    outstandingFines: unpaidTotal(v.id),
    dueSoon: active.filter((l) => l.dueAt >= now && l.dueAt < now + 3 * DAY).length,
  }
})
on('GET', '/me/loans', (ctx) => {
  const v = requireViewer(ctx)
  const history = ctx.q.get('status')?.toUpperCase() === 'HISTORY'
  return db().loans
    .filter((l) => l.memberId === v.id && (history ? l.status !== 'ACTIVE' : l.status === 'ACTIVE'))
    .sort(history ? (a, b) => b.checkedOutAt - a.checkedOutAt : (a, b) => a.dueAt - b.dueAt)
    .map(loanDto)
})
on('GET', '/me/holds', (ctx) => {
  const v = requireViewer(ctx)
  return db().holds.filter((h) => h.memberId === v.id && ACTIVE_HOLD.includes(h.status)).sort((a, b) => a.placedAt - b.placedAt).map(holdDto)
})
on('GET', '/me/fines', (ctx) => {
  const v = requireViewer(ctx)
  return db().fines.filter((f) => f.memberId === v.id).sort((a, b) => b.createdAt - a.createdAt).map(fineDto)
})

// notifications
const myNotes = (v: UserE) => db().notifications.filter((n) => n.userId === v.id)
on('GET', '/notifications', (ctx) =>
  myNotes(requireViewer(ctx)).sort((a, b) => b.createdAt - a.createdAt || b.id - a.id).slice(0, 50)
    .map((n) => ({ id: n.id, type: n.type, title: n.title, message: n.message, link: n.link, read: n.isRead, createdAt: iso(n.createdAt) })))
on('GET', '/notifications/unread-count', (ctx) => ({ count: myNotes(requireViewer(ctx)).filter((n) => !n.isRead).length }))
const noteDto = (n: NotificationE) => ({ id: n.id, type: n.type, title: n.title, message: n.message, link: n.link, read: n.isRead, createdAt: iso(n.createdAt) })
function noteFilter(category: string | null): (n: NotificationE) => boolean {
  if (!category) return () => true
  if (category === 'personal') return (n) => !STAFF_ALERTS.includes(n.type)
  if (!STAFF_ALERTS.includes(category)) throw badRequest('There is no such kind of notification.')
  return (n) => n.type === category
}
on('GET', '/notifications/history', (ctx) => {
  const v = requireViewer(ctx)
  const unread = ctx.q.get('unread')
  if (unread && unread !== 'true' && unread !== 'false') throw badRequest('unread must be true or false.')
  const keep = noteFilter(ctx.q.get('category'))
  const rows = myNotes(v).filter((n) => keep(n) && (unread !== 'true' || !n.isRead)).sort((a, b) => b.createdAt - a.createdAt || b.id - a.id)
  return paginate(rows, ctx.q.get('page'), ctx.q.get('size') ?? 20, noteDto)
})
on('GET', '/notifications/counts', (ctx) => {
  const byType: Record<string, number> = {}
  let unread = 0
  for (const n of myNotes(requireViewer(ctx)).filter((n) => !n.isRead)) {
    byType[n.type] = (byType[n.type] ?? 0) + 1
    unread++
  }
  return { unread, byType }
})
on('POST', '/notifications/read-all', (ctx) => {
  const keep = noteFilter(ctx.q.get('category'))
  for (const n of myNotes(requireViewer(ctx))) if (keep(n)) n.isRead = true
  return NO_CONTENT
})
on('POST', '/staff/announcements', (ctx) => {
  const v = requireAdmin(ctx)
  const title = String(ctx.body.title ?? '').trim()
  const message = String(ctx.body.message ?? '').trim()
  const errors: Record<string, string> = {}
  if (!title) errors.title = 'Give the announcement a title'
  else if (title.length > 160) errors.title = 'Keep the title under 160 characters'
  if (!message) errors.message = 'Write the announcement'
  else if (message.length > 500) errors.message = 'Keep the announcement under 500 characters'
  if (Object.keys(errors).length > 0) invalid(errors)
  const sent = alertStaff('STAFF_ANNOUNCE', title, message, null, `announce:${v.id}:${Date.now()}`)
  record(v, 'ANNOUNCEMENT', `sent staff the announcement "${title}"`)
  return created({ sent })
})
on('POST', '/notifications/:id/read', (ctx, id) => {
  const n = myNotes(requireViewer(ctx)).find((x) => x.id === id)
  if (!n) throw notFound('Notification')
  n.isRead = true
  return NO_CONTENT
})

// staff preferences
const PREF_CHOICES: Record<string, readonly string[]> = {
  tableDensity: ['comfortable', 'compact'], catalogueView: ['grid', 'list'], circulationTab: ['ACTIVE', 'OVERDUE', 'RETURNED', 'LOST', 'ALL'], dashboardRange: ['7', '30', '90', '365'],
}
on('GET', '/me/preferences', (ctx) => prefsOf(requireStaff(ctx).id))
on('PUT', '/me/preferences', (ctx) => {
  const v = requireStaff(ctx)
  const next: StaffPrefs = prefsOf(v.id)
  for (const [key, choices] of Object.entries(PREF_CHOICES)) {
    const value = ctx.body[key]
    if (value === undefined || value === null) continue
    if (!choices.includes(String(value))) throw badRequest(UNREADABLE)
    ;(next as unknown as Record<string, unknown>)[key] = value
  }
  for (const key of ['reduceMotion', 'largerText'] as const) {
    const value = ctx.body[key]
    if (value === undefined || value === null) continue
    if (typeof value !== 'boolean') throw badRequest(UNREADABLE)
    next[key] = value
  }
  if (ctx.body.mutedAlerts !== undefined && ctx.body.mutedAlerts !== null) {
    const muted = ctx.body.mutedAlerts
    if (!Array.isArray(muted) || muted.some((a) => typeof a !== 'string' || a === 'STAFF_ANNOUNCE' || !STAFF_ALERTS.includes(a))) {
      throw badRequest('Announcements from an admin always arrive, and other alert kinds must be ones the library sends.')
    }
    next.mutedAlerts = STAFF_ALERTS.filter((a) => muted.includes(a))
  }
  db().preferences[v.id] = next
  return next
})

// dashboard and settings
on('GET', '/dashboard', (ctx) => {
  requireStaff(ctx)
  return dashboard()
})
on('GET', '/dashboard/analytics', (ctx) => {
  requireStaff(ctx)
  return dashboardAnalytics(ctx.q)
})
on('GET', '/dashboard/activity', (ctx) => {
  requireStaff(ctx)
  return dashboardActivity(ctx.q)
})
// reports: the same shapes and figures as the server's, worked out from the browser's own data
type RGroup = 'day' | 'week' | 'month'
type RCell = string | number | null
interface RColumn { key: string; label: string; kind: 'text' | 'number' | 'money' | 'date' | 'datetime' | 'percent' }
interface RTable { key: string; title: string; note: string | null; columns: RColumn[]; rows: Record<string, RCell>[] }
const rcol = (key: string, label: string, kind: RColumn['kind'] = 'text'): RColumn => ({ key, label, kind })
const rfig = (label: string, value: number, kind: 'number' | 'money' = 'number', hint: string | null = null) => ({ label, value, kind, hint })
const rpct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0)
function rBucket(date: string, group: RGroup) {
  if (group === 'day') return date
  if (group === 'month') return `${date.slice(0, 7)}-01`
  const [y, m, d] = date.split('-').map(Number)
  return addDate(date, -((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7))
}
function rBuckets(from: string, to: string, group: RGroup) {
  const out: string[] = []
  for (let d = rBucket(from, group); d <= to; ) {
    out.push(d)
    if (group === 'day') d = addDate(d, 1)
    else if (group === 'week') d = addDate(d, 7)
    else {
      const [y, m] = d.split('-').map(Number)
      d = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10)
    }
  }
  return out
}
function rTally(buckets: string[], group: RGroup, items: { at: number; n?: number }[]) {
  const out = new Map(buckets.map((b) => [b, 0]))
  for (const i of items) {
    const k = rBucket(dayKey(i.at), group)
    if (out.has(k)) out.set(k, out.get(k)! + (i.n ?? 1))
  }
  return out
}
const periodCol = (group: RGroup) => rcol('period', group === 'month' ? 'Month' : group === 'week' ? 'Week of' : 'Day', 'date')
/** One spreadsheet cell; text a spreadsheet would run as a formula gets a leading apostrophe. */
export const rCsvCell = (v: RCell) => {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') return String(v)
  const t = v !== '' && '=+-@\t\r'.includes(v[0]) ? "'" + v : v
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
}
const STATE_NAMES: Record<string, string> = { AVAILABLE: 'On the shelf', ON_LOAN: 'On loan', ON_HOLD_SHELF: 'On the hold shelf', DAMAGED: 'Damaged', LOST: 'Lost', WITHDRAWN: 'Withdrawn' }
const REASON_NAMES: Record<string, string> = { OVERDUE: 'Late fees', LOST: 'Lost items', DAMAGE: 'Damage', OTHER: 'Other charges' }
const METHOD_NAMES: Record<string, string> = { CASH: 'Cash', CARD: 'Card', TRANSFER: 'Bank or UPI transfer', OTHER: 'Other' }
const LATE_BANDS: [string, number, number][] = [['1 to 3 days', 1, 3], ['4 to 7 days', 4, 7], ['8 to 14 days', 8, 14], ['15 to 30 days', 15, 30], ['More than 30 days', 31, Infinity]]

function buildReport(kind: string, q: Q) {
  if (!['circulation', 'inventory', 'members', 'financial'].includes(kind)) throw new HttpError(404, 'There is no such report.')
  const s = db()
  const now = Date.now()
  const today = dayKey(now)
  let to = readDate(q.get('to'), 'end') ?? today
  if (to > today) to = today
  const from = readDate(q.get('from'), 'start') ?? addDate(to, -29)
  if (from > to) throw badRequest('The start date must be on or before the end date.')
  const span = (Date.parse(to) - Date.parse(from)) / DAY + 1
  if (span > 366) throw badRequest('Pick a range of up to one year.')
  const g = q.get('group') || (span <= 31 ? 'day' : span <= 120 ? 'week' : 'month')
  if (!['day', 'week', 'month'].includes(g)) throw badRequest('Group by day, week or month.')
  const group = g as RGroup
  const start = zoneStart(from)
  const end = zoneStart(addDate(to, 1))
  const inRange = (t: number | null | undefined) => t != null && t >= start && t < end
  const buckets = rBuckets(from, to, group)
  const bookOfCopy = (copyId: number) => bookById(copyById(copyId)!.bookId)!
  let title = ''
  let figures: ReturnType<typeof rfig>[] = []
  let tables: RTable[] = []

  if (kind === 'circulation') {
    const outs = s.loans.filter((l) => inRange(l.checkedOutAt))
    const backs = s.loans.filter((l) => l.status === 'RETURNED' && inRange(l.returnedAt))
    const renews = s.loans.flatMap((l) => (l.renewalLog ?? []).filter((r) => inRange(r.at)).map((r) => ({ at: r.at })))
    const overdue = s.loans.filter((l) => l.status === 'ACTIVE' && l.dueAt < now).sort((a, b) => a.dueAt - b.dueAt || a.id - b.id)
    const o = rTally(buckets, group, outs.map((l) => ({ at: l.checkedOutAt })))
    const b = rTally(buckets, group, backs.map((l) => ({ at: l.returnedAt! })))
    const r = rTally(buckets, group, renews)
    const top = new Map<number, number>()
    for (const l of outs) top.set(bookOfCopy(l.copyId).id, (top.get(bookOfCopy(l.copyId).id) ?? 0) + 1)
    title = 'Circulation'
    figures = [
      rfig('Checkouts', outs.length),
      rfig('Returns', backs.length, 'number', `${backs.filter((l) => l.returnedAt! > l.dueAt).length} came back late`),
      rfig('Renewals', renews.length),
      rfig('Overdue now', overdue.length, 'number', 'Books out past their due date today'),
      rfig('Marked lost', s.loans.filter((l) => l.status === 'LOST' && inRange(l.returnedAt)).length),
      rfig('Borrowers', new Set(outs.map((l) => l.memberId)).size, 'number', 'Members who took out at least one book'),
    ]
    tables = [
      { key: 'activity', title: `Circulation by ${group}`, note: null, columns: [periodCol(group), rcol('checkouts', 'Checkouts', 'number'), rcol('returns', 'Returns', 'number'), rcol('renewals', 'Renewals', 'number')], rows: buckets.map((k) => ({ period: k, checkouts: o.get(k)!, returns: b.get(k)!, renewals: r.get(k)! })) },
      { key: 'mostBorrowed', title: 'Most borrowed books', note: 'The 20 titles taken out most in this period.', columns: [rcol('title', 'Book'), rcol('authors', 'Author'), rcol('checkouts', 'Checkouts', 'number')], rows: [...top].map(([id, n]) => ({ b: bookById(id)!, n })).sort((x, y) => y.n - x.n || lower(x.b.title).localeCompare(lower(y.b.title))).slice(0, 20).map(({ b: bk, n }) => ({ title: bk.title, authors: bk.authors, checkouts: n })) },
      { key: 'overdue', title: 'Overdue loans now', note: 'Every book out past its due date, oldest due first. Not limited to the period.', columns: [rcol('title', 'Book'), rcol('barcode', 'Copy'), rcol('card', 'Library card'), rcol('member', 'Member'), rcol('dueAt', 'Due', 'date'), rcol('daysLate', 'Days late', 'number')], rows: overdue.slice(0, 500).map((l) => { const u = userById(l.memberId)!; return { title: bookOfCopy(l.copyId).title, barcode: copyById(l.copyId)!.barcode, card: u.cardNumber, member: u.fullName, dueAt: iso(l.dueAt), daysLate: Math.max(1, Math.ceil((now - l.dueAt) / DAY)) } }) },
    ]
  } else if (kind === 'inventory') {
    const count = new Map<string, number>()
    for (const c of s.copies) count.set(c.status, (count.get(c.status) ?? 0) + 1)
    const total = s.copies.length
    const inStock = total - (count.get('LOST') ?? 0) - (count.get('WITHDRAWN') ?? 0)
    const cond = new Map<string, number>()
    for (const c of s.copies) if (c.status !== 'LOST' && c.status !== 'WITHDRAWN') cond.set(c.condition ?? 'GOOD', (cond.get(c.condition ?? 'GOOD') ?? 0) + 1)
    const added = s.copies.filter((c) => inRange(c.acquiredAt))
    const newTitles = s.books.filter((b) => inRange(b.createdAt))
    const a = rTally(buckets, group, added.map((c) => ({ at: c.acquiredAt })))
    const t = rTally(buckets, group, newTitles.map((b) => ({ at: b.createdAt })))
    const lastOut = new Map<number, number>()
    const borrowedNow = new Set<number>()
    for (const l of s.loans) {
      const id = bookOfCopy(l.copyId).id
      lastOut.set(id, Math.max(lastOut.get(id) ?? 0, l.checkedOutAt))
      if (inRange(l.checkedOutAt)) borrowedNow.add(id)
    }
    const onHand = new Map<number, number>()
    for (const c of s.copies) if (c.status !== 'LOST' && c.status !== 'WITHDRAWN') onHand.set(c.bookId, (onHand.get(c.bookId) ?? 0) + 1)
    const quiet = [...onHand].filter(([id]) => !borrowedNow.has(id)).map(([id, n]) => ({ b: bookById(id)!, n, last: lastOut.get(id) ?? null }))
      .sort((x, y) => (x.last ?? -Infinity) - (y.last ?? -Infinity) || lower(x.b.title).localeCompare(lower(y.b.title))).slice(0, 50)
    title = 'Inventory'
    figures = [
      rfig('Titles', s.books.length, 'number', `${new Set(s.copies.map((c) => c.bookId)).size} with physical copies`),
      rfig('Physical copies', inStock, 'number', 'Not counting lost or withdrawn copies'),
      rfig('On the shelf', count.get('AVAILABLE') ?? 0, 'number', `${rpct(count.get('AVAILABLE') ?? 0, inStock)}% of copies`),
      rfig('Damaged', count.get('DAMAGED') ?? 0),
      rfig('Lost', count.get('LOST') ?? 0),
      rfig('Copies added', added.length, 'number', `${newTitles.length} new titles in this period`),
    ]
    tables = [
      { key: 'availability', title: 'Copies by status', note: 'Every physical copy as it stands now.', columns: [rcol('status', 'Status'), rcol('copies', 'Copies', 'number'), rcol('share', 'Share', 'percent')], rows: Object.keys(STATE_NAMES).map((k) => ({ status: STATE_NAMES[k], copies: count.get(k) ?? 0, share: rpct(count.get(k) ?? 0, total) })) },
      { key: 'condition', title: 'Copies by condition', note: 'Copies still in the collection, not lost or withdrawn.', columns: [rcol('condition', 'Condition'), rcol('copies', 'Copies', 'number')], rows: ['NEW', 'GOOD', 'FAIR', 'POOR'].map((k) => ({ condition: k[0] + k.slice(1).toLowerCase(), copies: cond.get(k) ?? 0 })) },
      { key: 'growth', title: `Collection growth by ${group}`, note: null, columns: [periodCol(group), rcol('copies', 'Copies added', 'number'), rcol('titles', 'Titles added', 'number')], rows: buckets.map((k) => ({ period: k, copies: a.get(k)!, titles: t.get(k)! })) },
      { key: 'lowCirculation', title: 'Not borrowed in this period', note: 'Up to 50 titles with copies on hand that nobody took out, longest unborrowed first.', columns: [rcol('title', 'Book'), rcol('authors', 'Author'), rcol('copies', 'Copies', 'number'), rcol('lastBorrowed', 'Last borrowed', 'date')], rows: quiet.map((x) => ({ title: x.b.title, authors: x.b.authors, copies: x.n, lastBorrowed: x.last ? iso(x.last) : null })) },
    ]
  } else if (kind === 'members') {
    const members = s.users.filter((u) => u.role === 'MEMBER')
    const active = members.filter((u) => u.status === 'ACTIVE').length
    const joined = members.filter((u) => inRange(u.createdAt))
    const outs = s.loans.filter((l) => inRange(l.checkedOutAt))
    const borrowers = new Set(outs.map((l) => l.memberId)).size
    const j = rTally(buckets, group, joined.map((u) => ({ at: u.createdAt })))
    const busy = new Map<number, number>()
    for (const l of outs) busy.set(l.memberId, (busy.get(l.memberId) ?? 0) + 1)
    const bands = LATE_BANDS.map(([band]) => ({ band, returns: 0 }))
    for (const l of s.loans) {
      if (l.status !== 'RETURNED' || !inRange(l.returnedAt) || l.returnedAt! <= l.dueAt) continue
      const days = Math.max(1, Math.ceil((l.returnedAt! - l.dueAt) / DAY))
      bands[LATE_BANDS.findIndex(([, lo, hi]) => days >= lo && days <= hi)].returns++
    }
    title = 'Members'
    figures = [
      rfig('Members', members.length, 'number', `${active} active, ${members.length - active} suspended`),
      rfig('New members', joined.length, 'number', 'Joined in this period'),
      rfig('Borrowed in this period', borrowers, 'number', `${rpct(borrowers, members.length)}% of members`),
      rfig('With overdue books now', new Set(s.loans.filter((l) => l.status === 'ACTIVE' && l.dueAt < now).map((l) => l.memberId)).size),
    ]
    tables = [
      { key: 'registrations', title: `New members by ${group}`, note: null, columns: [periodCol(group), rcol('joined', 'Joined', 'number')], rows: buckets.map((k) => ({ period: k, joined: j.get(k)! })) },
      { key: 'status', title: 'Membership status', note: 'Every member account as it stands now.', columns: [rcol('status', 'Status'), rcol('members', 'Members', 'number'), rcol('share', 'Share', 'percent')], rows: [{ status: 'Active', members: active, share: rpct(active, members.length) }, { status: 'Suspended', members: members.length - active, share: rpct(members.length - active, members.length) }] },
      { key: 'mostActive', title: 'Most active borrowers', note: 'The 20 members who took out most books in this period, by library card only.', columns: [rcol('card', 'Library card'), rcol('checkouts', 'Checkouts', 'number')], rows: [...busy].map(([id, n]) => ({ card: userById(id)!.cardNumber, checkouts: n })).sort((x, y) => y.checkouts - x.checkouts || x.card.localeCompare(y.card)).slice(0, 20) },
      { key: 'lateReturns', title: 'Late returns by how late', note: 'Books returned late in this period, grouped by days past the due date. No one is named.', columns: [rcol('band', 'Days late'), rcol('returns', 'Returns', 'number')], rows: bands },
    ]
  } else {
    const charges = s.fines.filter((f) => inRange(f.createdAt))
    const pays = s.payments.filter((p) => inRange(p.paidAt)).sort((a, b) => b.paidAt - a.paidAt || b.id - a.id)
    const legacy = s.fines.filter((f) => f.status === 'PAID' && !(f.paidAmount ?? 0) && inRange(f.resolvedAt))
    const waived = s.fines.filter((f) => f.status === 'WAIVED' && inRange(f.resolvedAt))
    const cents = (n: number) => Math.round(n * 100)
    const c = rTally(buckets, group, charges.map((f) => ({ at: f.createdAt, n: cents(f.amount) })))
    const pd = rTally(buckets, group, [...pays.map((p) => ({ at: p.paidAt, n: cents(p.amount) })), ...legacy.map((f) => ({ at: f.resolvedAt!, n: cents(f.amount) }))])
    const w = rTally(buckets, group, waived.map((f) => ({ at: f.resolvedAt!, n: cents(f.amount - (f.paidAmount ?? 0)) })))
    const sum = (m: Map<string, number>) => [...m.values()].reduce((a, n) => a + n, 0) / 100
    const owed = s.fines.filter((f) => f.status === 'UNPAID')
    const methods = new Map<string, { n: number; c: number }>()
    for (const p of pays) methods.set(p.method, { n: (methods.get(p.method)?.n ?? 0) + 1, c: (methods.get(p.method)?.c ?? 0) + cents(p.amount) })
    const paidCount = pays.length + legacy.length
    title = 'Fines and payments'
    figures = [
      rfig('Charged', sum(c), 'money', `${charges.length} ${charges.length === 1 ? 'charge' : 'charges'}`),
      rfig('Collected', sum(pd), 'money', `${paidCount} ${paidCount === 1 ? 'payment' : 'payments'}`),
      rfig('Waived', sum(w), 'money', `${waived.length} ${waived.length === 1 ? 'fine' : 'fines'}`),
      rfig('Owed now', money(owed.reduce((a, f) => a + fineBalance(f), 0)), 'money', 'Not limited to the period'),
    ]
    tables = [
      { key: 'collection', title: `Charged, collected and waived by ${group}`, note: null, columns: [periodCol(group), rcol('charged', 'Charged', 'money'), rcol('collected', 'Collected', 'money'), rcol('waived', 'Waived', 'money')], rows: buckets.map((k) => ({ period: k, charged: c.get(k)! / 100, collected: pd.get(k)! / 100, waived: w.get(k)! / 100 })) },
      { key: 'outstanding', title: 'Owed now by reason', note: 'What members still owe today, whatever the period.', columns: [rcol('reason', 'Reason'), rcol('fines', 'Fines', 'number'), rcol('owed', 'Owed', 'money')], rows: Object.keys(REASON_NAMES).map((k) => { const rows = owed.filter((f) => f.reason === k); return { reason: REASON_NAMES[k], fines: rows.length, owed: money(rows.reduce((a, f) => a + fineBalance(f), 0)) } }) },
      { key: 'methods', title: 'Payments by method', note: null, columns: [rcol('method', 'Paid by'), rcol('payments', 'Payments', 'number'), rcol('amount', 'Amount', 'money')], rows: Object.keys(METHOD_NAMES).map((k) => ({ method: METHOD_NAMES[k], payments: methods.get(k)?.n ?? 0, amount: (methods.get(k)?.c ?? 0) / 100 })) },
      { key: 'payments', title: 'Payment history', note: 'Every payment taken in this period, newest first, by library card.', columns: [rcol('receipt', 'Receipt'), rcol('paidAt', 'Paid', 'datetime'), rcol('card', 'Library card'), rcol('amount', 'Amount', 'money'), rcol('method', 'Paid by'), rcol('receivedBy', 'Taken by')], rows: pays.map((p) => ({ receipt: `RCPT-${String(p.id).padStart(6, '0')}`, paidAt: iso(p.paidAt), card: userById(p.memberId)!.cardNumber, amount: p.amount, method: METHOD_NAMES[p.method] ?? p.method, receivedBy: p.receivedBy ? (userById(p.receivedBy)?.fullName ?? 'Library staff') : 'Library staff' })) },
    ]
  }
  return { kind, title, from, to, group, currency: s.settings.currency, generatedAt: new Date(now).toISOString(), figures, tables }
}
on('GET', '/reports/:s', (ctx, _id, kind) => {
  requireStaff(ctx)
  const report = buildReport(kind, ctx.q)
  const format = ctx.q.get('format')
  if (!format || format === 'json') return report
  if (format !== 'csv') throw badRequest('Ask for json or csv.')
  const key = ctx.q.get('table') ?? report.tables[0].key
  const table = report.tables.find((t) => t.key === key)
  if (!table) throw badRequest(`Pick one of the report's tables: ${report.tables.map((t) => t.key).join(', ')}.`)
  const lines = [table.columns.map((c) => rCsvCell(c.label)).join(','), ...table.rows.map((r) => table.columns.map((c) => rCsvCell(r[c.key] ?? null)).join(','))]
  return new Response('\ufeff' + lines.join('\r\n') + '\r\n', {
    status: 200,
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${kind}-${table.key}-${report.from}-to-${report.to}.csv"` },
  })
})

on('GET', '/settings', () => db().settings)
on('PUT', '/settings', (ctx) => {
  const v = requireAdmin(ctx)
  const b = ctx.body
  const errors: Record<string, string> = {}
  if (!blankToNull(b.libraryName)) errors.libraryName = "Enter the library's name"
  if (!/^[A-Z]{3}$/.test(String(b.currency ?? ''))) errors.currency = 'Use a 3-letter currency code, like INR or USD'
  const ints: [keyof Settings, number, number][] = [['loanDays', 1, 365], ['renewalDays', 1, 365], ['maxRenewals', 0, 20], ['maxActiveLoans', 1, 100], ['holdPickupDays', 1, 60]]
  for (const [k, lo, hi] of ints) {
    const n = Number(b[k])
    if (!Number.isInteger(n) || n < lo || n > hi) errors[k] = `Enter a whole number from ${lo} to ${hi}`
  }
  for (const k of ['finePerDay', 'maxFinePerLoan', 'lostItemFee', 'fineBlockThreshold'] as const) {
    const n = Number(b[k])
    if (b[k] === null || b[k] === '' || !Number.isFinite(n) || n < 0) errors[k] = 'Enter zero or more'
  }
  if (typeof b.announcement === 'string' && b.announcement.length > 500) errors.announcement = 'Keep it under 500 characters'
  invalid(errors)
  const s = db()
  s.settings = {
    libraryName: String(b.libraryName).trim(), currency: String(b.currency),
    loanDays: Number(b.loanDays), renewalDays: Number(b.renewalDays), maxRenewals: Number(b.maxRenewals),
    maxActiveLoans: Number(b.maxActiveLoans), finePerDay: Number(b.finePerDay), maxFinePerLoan: Number(b.maxFinePerLoan),
    lostItemFee: Number(b.lostItemFee), holdPickupDays: Number(b.holdPickupDays), fineBlockThreshold: Number(b.fineBlockThreshold),
    announcement: blankToNull(b.announcement),
    allowRegistration: b.allowRegistration == null ? s.settings.allowRegistration !== false : Boolean(b.allowRegistration),
    readerEnabled: b.readerEnabled == null ? s.settings.readerEnabled !== false : Boolean(b.readerEnabled),
  }
  record(v, 'SETTINGS', 'updated the library settings')
  return s.settings
})

// ---------------------------------------------------------------- reading

const GUTENBERG_URL = /^https:\/\/www\.gutenberg\.org\/ebooks\/(\d{1,8})\/?$/
function gutenbergId(b: BookE): number | null {
  const m = GUTENBERG_URL.exec(b.readUrl ?? '')
  return m ? Number(m[1]) : null
}

/**
 * The demo site ships the texts of its free books as gzipped static files (texts/{id}.txt.gz), listed in
 * texts/index.json. When that list can't be read (local development, tests), every free book counts as readable
 * and a missing text gets a friendly message.
 */
let shipped: Set<number> | null = null
let shippedLoad: Promise<void> | null = null
function loadShipped(): Promise<void> {
  shippedLoad ??= (async () => {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}texts/index.json`)
      if (res.ok) shipped = new Set((await res.json()) as number[])
    } catch {
      shipped = null
    }
  })()
  return shippedLoad
}

function readable(b: BookE) {
  if (db().settings.readerEnabled === false) return false
  const gid = gutenbergId(b)
  return gid != null && (shipped == null || shipped.has(gid))
}

/** Reads a shipped text: the gzipped file first, then a plain .txt (used in local development). */
async function loadText(gid: number): Promise<string | null> {
  for (const name of [`${gid}.txt.gz`, `${gid}.txt`]) {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}texts/${name}`)
      if (!res.ok) continue
      return await decodeText(new Uint8Array(await res.arrayBuffer()))
    } catch {
      /* try the next name */
    }
  }
  return null
}

/** Unzips gzip bytes (some hosts unzip them on the way, so plain text is accepted too). */
export async function decodeText(bytes: Uint8Array): Promise<string> {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Response(bytes as BodyInit).body!.pipeThrough(new DecompressionStream('gzip'))
    return await new Response(stream).text()
  }
  return new TextDecoder().decode(bytes)
}

/** The pictures of a shipped book (texts/{id}.pictures.json), when its illustrated edition has any. */
async function loadPictures(gid: number): Promise<Illustration[]> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}texts/${gid}.pictures.json`)
    if (!res.ok) return []
    const list = (await res.json()) as unknown
    return Array.isArray(list) ? (list as Illustration[]) : []
  } catch {
    return []
  }
}

const textCache = new Map<number, { text: string; chapters: { title: string; offset: number }[]; illustrations: Illustration[] }>()

on('GET', '/books/:id/text', async (_ctx, id) => {
  const b = requireBook(id)
  if (db().settings.readerEnabled === false) throw forbidden('Reading online is turned off for this library.')
  const gid = gutenbergId(b)
  if (gid == null) throw notFound('A free text for this book')
  let entry = textCache.get(gid)
  if (!entry) {
    const [raw, illustrations] = await Promise.all([loadText(gid), loadPictures(gid)])
    if (raw == null || raw.trimStart().startsWith('<')) {
      throw new HttpError(404, "This book's text couldn't be loaded right now. You can read it free on Project Gutenberg.")
    }
    const text = textBody(raw)
    entry = { text, chapters: textChapters(text), illustrations }
    textCache.set(gid, entry)
    while (textCache.size > 8) textCache.delete(textCache.keys().next().value!)
  }
  return {
    bookId: b.id, title: b.title, authors: b.authors, text: entry.text, chapters: entry.chapters, sourceUrl: b.readUrl,
    illustrations: entry.illustrations,
  }
})

function readingDto(p: ProgressE) {
  const b = bookById(p.bookId)!
  return {
    bookId: b.id, title: b.title, authors: b.authors, coverUrl: b.coverUrl, genre: b.genre, position: p.position,
    percent: p.percent, startedAt: iso(p.startedAt), updatedAt: iso(p.updatedAt), finishedAt: iso(p.finishedAt),
  }
}

on('PUT', '/me/reading/:id', (ctx, id) => {
  const v = requireViewer(ctx)
  const b = requireBook(id)
  if (!readable(b)) throw badRequest("This book can't be read online.")
  const position = Number(ctx.body.position)
  const percent = Number(ctx.body.percent)
  const errors: Record<string, string> = {}
  if (!Number.isInteger(position) || position < 0) errors.position = 'Enter zero or more'
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) errors.percent = 'Enter a number from 0 to 100'
  invalid(errors)
  const s = db()
  const now = Date.now()
  let p = s.progress.find((x) => x.userId === v.id && x.bookId === id)
  if (!p) {
    p = { id: nextId(s.progress), userId: v.id, bookId: id, position: 0, percent: 0, startedAt: now, updatedAt: now, finishedAt: null }
    s.progress.push(p)
  }
  p.position = position
  p.percent = Math.round(percent * 100) / 100
  p.updatedAt = now
  const days = (s.readingDays[v.id] ??= [])
  if (!days.includes(dayKey(now))) days.push(dayKey(now))
  if (percent >= 98 && !p.finishedAt) {
    p.finishedAt = now
    record(v, 'BOOK_FINISHED', `finished reading ${b.title}`)
  }
  return readingDto(p)
})
on('DELETE', '/me/reading/:id', (ctx, id) => {
  const v = requireViewer(ctx)
  db().progress = db().progress.filter((p) => !(p.userId === v.id && p.bookId === id))
  return NO_CONTENT
})
on('GET', '/me/reading', (ctx) => {
  const v = requireViewer(ctx)
  return db().progress.filter((p) => p.userId === v.id && bookById(p.bookId)).sort((a, b) => b.updatedAt - a.updatedAt).map(readingDto)
})

function stats(v: UserE) {
  const mine = db().progress.filter((p) => p.userId === v.id)
  const year = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric' }).format(new Date())
  const thisYear = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric' }).format(new Date(t)) === year
  return {
    readingGoal: v.readingGoal ?? null,
    finishedThisYear: mine.filter((p) => p.finishedAt && thisYear(p.finishedAt)).length,
    finishedTotal: mine.filter((p) => p.finishedAt).length,
    inProgress: mine.filter((p) => !p.finishedAt).length,
    saved: db().favorites.filter((f) => f.userId === v.id).length,
    ...streaks(db().readingDays[v.id] ?? [], dayKey(Date.now())),
    genresFinished: new Set(mine.filter((p) => p.finishedAt).map((p) => bookById(p.bookId)?.genre).filter(Boolean)).size,
  }
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)

/** Days in a row with reading (today or up to yesterday), the longest run, and the last five weeks. */
function streaks(days: string[], today: string) {
  const set = new Set(days)
  let current = 0
  for (let d = set.has(today) ? today : addDays(today, -1); set.has(d); d = addDays(d, -1)) current++
  let best = 0
  let run = 0
  let prev: string | null = null
  for (const d of [...days].sort()) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1
    best = Math.max(best, run)
    prev = d
  }
  const since = addDays(today, -34)
  return { streakDays: current, bestStreak: Math.max(best, current), recentDays: days.filter((d) => d >= since).sort() }
}

// highlights and notes
const COLORS = ['yellow', 'green', 'blue', 'pink']
function highlightDto(h: HighlightE) {
  const b = bookById(h.bookId)
  const { userId: _u, ...rest } = h
  return { ...rest, title: b?.title ?? '', authors: b?.authors ?? '', createdAt: iso(h.createdAt), updatedAt: iso(h.updatedAt) }
}
on('GET', '/me/highlights', (ctx) => {
  const v = requireViewer(ctx)
  const book = Number(ctx.q.get('bookId'))
  const mine = db().highlights.filter((h) => h.userId === v.id)
  if (book) return mine.filter((h) => h.bookId === book).sort((a, b) => a.startBlock - b.startBlock || a.startChar - b.startChar || a.id - b.id).map(highlightDto)
  return mine.sort((a, b) => b.createdAt - a.createdAt).slice(0, 500).map(highlightDto)
})
on('POST', '/me/highlights', (ctx) => {
  const v = requireViewer(ctx)
  const b = requireBook(Number(ctx.body.bookId))
  const n = (k: string) => Number(ctx.body[k])
  const quote = typeof ctx.body.quote === 'string' ? ctx.body.quote.trim() : ''
  const color = typeof ctx.body.color === 'string' ? ctx.body.color : 'yellow'
  const errors: Record<string, string> = {}
  for (const k of ['startBlock', 'startChar', 'endBlock', 'endChar']) if (!Number.isInteger(n(k)) || n(k) < 0) errors[k] = 'must be zero or more'
  if (!quote) errors.quote = 'Select some text to highlight'
  if (!COLORS.includes(color)) errors.color = 'Pick yellow, green, blue or pink'
  invalid(errors)
  const now = Date.now()
  const note = blankToNull(ctx.body.note)
  const h: HighlightE = { id: nextId(db().highlights), userId: v.id, bookId: b.id, startBlock: n('startBlock'), startChar: n('startChar'), endBlock: n('endBlock'), endChar: n('endChar'), quote: quote.slice(0, 5000), note, color, createdAt: now, updatedAt: now }
  db().highlights.push(h)
  return created(highlightDto(h))
})
on('PATCH', '/me/highlights/:id', (ctx, id) => {
  const v = requireViewer(ctx)
  const h = db().highlights.find((x) => x.id === id && x.userId === v.id)
  if (!h) throw notFound('Highlight')
  if ('note' in ctx.body) h.note = blankToNull(ctx.body.note)
  if (typeof ctx.body.color === 'string') {
    invalid(COLORS.includes(ctx.body.color) ? {} : { color: 'Pick yellow, green, blue or pink' })
    h.color = ctx.body.color
  }
  h.updatedAt = Date.now()
  return highlightDto(h)
})
on('DELETE', '/me/highlights/:id', (ctx, id) => {
  const v = requireViewer(ctx)
  db().highlights = db().highlights.filter((x) => !(x.id === id && x.userId === v.id))
  return NO_CONTENT
})

// reading challenges
function shortName(full: string) {
  const parts = full.trim().split(/\s+/)
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0]
}
function challengeDto(c: ChallengeE, v: UserE) {
  const today = dayKey(Date.now())
  const counts = c.members
    .map((m) => ({
      userId: m.userId,
      name: shortName(userById(m.userId)?.fullName ?? 'Reader'),
      n: db().progress.filter((p) => p.userId === m.userId && p.finishedAt && dayKey(p.finishedAt) >= c.startsOn && dayKey(p.finishedAt) <= c.endsOn).length,
    }))
    .sort((a, b) => b.n - a.n || a.userId - b.userId)
  const mine = counts.find((r) => r.userId === v.id)
  return {
    id: c.id,
    title: c.title,
    description: c.description,
    goal: c.goal,
    startsOn: c.startsOn,
    endsOn: c.endsOn,
    status: today < c.startsOn ? 'UPCOMING' : today > c.endsOn ? 'ENDED' : 'ACTIVE',
    members: counts.length,
    joined: !!mine,
    finished: mine?.n ?? 0,
    leaders: counts.slice(0, 10).map((r) => ({ name: r.name, finished: r.n, you: r.userId === v.id })),
  }
}
on('GET', '/challenges', (ctx) => {
  const v = requireViewer(ctx)
  const since = addDays(dayKey(Date.now()), -30)
  const list = isStaff(v) ? [...db().challenges].sort((a, b) => b.endsOn.localeCompare(a.endsOn)) : db().challenges.filter((c) => c.endsOn >= since).sort((a, b) => a.startsOn.localeCompare(b.startsOn))
  return list.map((c) => challengeDto(c, v))
})
on('POST', '/challenges', (ctx) => {
  const v = requireStaff(ctx)
  const title = blankToNull(ctx.body.title)
  const goal = Number(ctx.body.goal)
  const startsOn = String(ctx.body.startsOn ?? '')
  const endsOn = String(ctx.body.endsOn ?? '')
  const date = /^\d{4}-\d{2}-\d{2}$/
  const errors: Record<string, string> = {}
  if (!title) errors.title = 'Give the challenge a name'
  if (!Number.isInteger(goal) || goal < 1 || goal > 500) errors.goal = 'Pick from 1 to 500 books'
  if (!date.test(startsOn)) errors.startsOn = 'Pick a start date'
  if (!date.test(endsOn)) errors.endsOn = 'Pick an end date'
  else if (date.test(startsOn) && endsOn < startsOn) errors.endsOn = 'The end date must be on or after the start date'
  invalid(errors)
  const c: ChallengeE = { id: nextId(db().challenges), title: title!.slice(0, 120), description: blankToNull(ctx.body.description)?.slice(0, 1000) ?? null, goal, startsOn, endsOn, createdAt: Date.now(), members: [] }
  db().challenges.push(c)
  record(v, 'CHALLENGE_CREATED', `set up the reading challenge "${c.title}"`)
  return created(challengeDto(c, v))
})
on('DELETE', '/challenges/:id', (ctx, id) => {
  const v = requireStaff(ctx)
  const c = db().challenges.find((x) => x.id === id)
  if (!c) throw notFound('Challenge')
  db().challenges = db().challenges.filter((x) => x.id !== id)
  record(v, 'CHALLENGE_DELETED', `removed the reading challenge "${c.title}"`)
  return NO_CONTENT
})
for (const join of [true, false]) {
  on(join ? 'PUT' : 'DELETE', '/challenges/:id/join', (ctx, id) => {
    const v = requireViewer(ctx)
    const c = db().challenges.find((x) => x.id === id)
    if (!c) throw notFound('Challenge')
    c.members = c.members.filter((m) => m.userId !== v.id)
    if (join) c.members.push({ userId: v.id, joinedAt: Date.now() })
    return challengeDto(c, v)
  })
}
on('GET', '/me/stats', (ctx) => stats(requireViewer(ctx)))
on('PUT', '/me/goal', (ctx) => {
  const v = requireViewer(ctx)
  const goal = ctx.body.goal
  if (goal != null) {
    const n = Number(goal)
    invalid(Number.isInteger(n) && n >= 1 && n <= 1000 ? {} : { goal: 'Pick a number from 1 to 1000' })
    v.readingGoal = n
  } else v.readingGoal = null
  return stats(v)
})
on('GET', '/me/favorites', (ctx) => {
  const v = requireViewer(ctx)
  return db().favorites.filter((f) => f.userId === v.id).sort((a, b) => b.createdAt - a.createdAt)
    .map((f) => bookById(f.bookId)).filter((b): b is BookE => !!b).map(bookSummary)
})
on('PUT', '/books/:id/favorite', (ctx, id) => {
  const v = requireViewer(ctx)
  requireBook(id)
  const s = db()
  if (!s.favorites.some((f) => f.userId === v.id && f.bookId === id)) s.favorites.push({ userId: v.id, bookId: id, createdAt: Date.now() })
  return NO_CONTENT
})
on('DELETE', '/books/:id/favorite', (ctx, id) => {
  const v = requireViewer(ctx)
  db().favorites = db().favorites.filter((f) => !(f.userId === v.id && f.bookId === id))
  return NO_CONTENT
})

// ---------------------------------------------------------------- admin portal

on('GET', '/admin/storage', (ctx) => {
  requireAdmin(ctx)
  return { kind: 'local', location: 'this browser (demo)', bookFiles: 0, uploadedCovers: db().books.filter((b) => b.coverUrl?.startsWith('data:')).length }
})
on('GET', '/admin/overview', (ctx) => {
  requireAdmin(ctx)
  const s = db()
  const count = (role: Role) => s.users.filter((u) => u.role === role).length
  const today = Date.now()
  const signupsByDay = Array.from({ length: 30 }, (_, i) => {
    const key = dayKey(today - (29 - i) * DAY)
    return { date: key, count: s.users.filter((u) => dayKey(u.createdAt) === key).length }
  })
  const readers = new Map<number, number>()
  for (const p of s.progress) readers.set(p.bookId, (readers.get(p.bookId) ?? 0) + 1)
  const mostRead = [...readers.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 8)
    .map(([bookId, n]) => ({ b: bookById(bookId), n })).filter((x) => x.b)
    .map(({ b, n }) => ({ bookId: b!.id, title: b!.title, authors: b!.authors, coverUrl: b!.coverUrl, readers: n }))
  const free = s.books.filter((b) => gutenbergId(b) != null)
  return {
    users: { total: s.users.length, admins: count('ADMIN'), librarians: count('LIBRARIAN'), members: count('MEMBER'), suspended: s.users.filter((u) => u.status === 'SUSPENDED').length },
    books: {
      titles: s.books.length,
      copies: s.copies.filter((c) => c.status !== 'LOST' && c.status !== 'WITHDRAWN').length,
      freeBooks: free.length,
      textsStored: shipped ? free.filter((b) => shipped!.has(gutenbergId(b)!)).length : 0,
    },
    reading: { readers: new Set(s.progress.map((p) => p.userId)).size, booksStarted: s.progress.length, booksFinished: s.progress.filter((p) => p.finishedAt).length },
    reviews: s.reviews.length,
    signupsByDay,
    mostRead,
  }
})
on('GET', '/admin/activity/actions', (ctx) => {
  requireAdmin(ctx)
  return [...new Set(db().activities.map((a) => a.action))].sort()
})
on('GET', '/admin/activity', (ctx) => {
  requireAdmin(ctx)
  const q = lower(ctx.q.get('q'))
  const action = ctx.q.get('action')
  const rows = db().activities
    .filter((a) => (!action || a.action === action) && (!q || lower(a.actorName).includes(q) || lower(a.details).includes(q)))
    .sort((a, b) => b.createdAt - a.createdAt || b.id - a.id)
  return paginate(rows, ctx.q.get('page'), ctx.q.get('size'), activityDto)
})
on('GET', '/admin/reviews', (ctx) => {
  requireAdmin(ctx)
  const q = lower(ctx.q.get('q'))
  const rating = Number(ctx.q.get('rating') ?? 0)
  const rows = db().reviews
    .map((r) => ({ r, b: bookById(r.bookId), m: userById(r.memberId) }))
    .filter(({ r, b, m }) => (!rating || r.rating === rating) && (!q || lower(r.comment).includes(q) || lower(b?.title).includes(q) || lower(m?.fullName).includes(q)))
    .sort((a, b) => b.r.createdAt - a.r.createdAt)
  return paginate(rows, ctx.q.get('page'), ctx.q.get('size'), ({ r, b, m }) => ({
    id: r.id, bookId: r.bookId, bookTitle: b?.title ?? 'Removed book', memberId: r.memberId, memberName: m?.fullName ?? 'Former member',
    rating: r.rating, comment: r.comment, createdAt: iso(r.createdAt),
  }))
})
on('POST', '/admin/users/:id/password', (ctx, id) => {
  const v = requireAdmin(ctx)
  const u = requireUser(id)
  const next = String(ctx.body.newPassword ?? '')
  invalid(next.length >= 8 ? {} : { newPassword: 'Use at least 8 characters' })
  db().passwords[u.email] = next
  record(v, 'PASSWORD_RESET', `set a new password for ${u.fullName}`)
  return NO_CONTENT
})
on('POST', '/admin/books/bulk', (ctx) => {
  const v = requireAdmin(ctx)
  const ids = Array.isArray(ctx.body.ids) ? (ctx.body.ids as unknown[]).map(Number) : []
  const action = String(ctx.body.action ?? '')
  const errors: Record<string, string> = {}
  if (!ids.length) errors.ids = 'Pick at least one book'
  if (!['DELETE', 'SET_GENRE', 'ADD_COPY'].includes(action)) errors.action = 'Pick an action'
  const genre = blankToNull(ctx.body.genre)
  if (action === 'SET_GENRE' && !genre) errors.genre = 'Enter a genre'
  invalid(errors)
  const result = { done: 0, skipped: 0, errors: [] as string[] }
  for (const id of ids) {
    const b = bookById(id)
    if (!b) {
      result.skipped++
      continue
    }
    try {
      if (action === 'DELETE') deleteBook(b, v)
      else if (action === 'SET_GENRE') b.genre = genre
      else addCopies(b, 1, null)
      result.done++
    } catch (e) {
      result.skipped++
      if (e instanceof HttpError && result.errors.length < 10) result.errors.push(`${b.title}: ${e.message}`)
    }
  }
  const what = action === 'DELETE' ? 'removed' : action === 'SET_GENRE' ? `moved to ${genre}` : 'added a copy to'
  if (result.done) record(v, 'BULK_EDIT', `${what} ${result.done} book${result.done === 1 ? '' : 's'}`)
  return result
})
function textStatus() {
  const free = db().books.filter((b) => gutenbergId(b) != null)
  const stored = shipped ? free.filter((b) => shipped!.has(gutenbergId(b)!)).length : 0
  return { freeBooks: free.length, stored, running: false, queued: 0, done: 0, failed: 0, lastError: null }
}
on('GET', '/admin/texts', (ctx) => {
  requireAdmin(ctx)
  return textStatus()
})
on('POST', '/admin/texts', (ctx) => {
  requireAdmin(ctx)
  throw badRequest('The demo site already comes with the texts of all its free books. Storing texts in a database needs the full app with its server.')
})
on('POST', '/admin/gutenberg', (ctx) => {
  requireAdmin(ctx)
  throw badRequest('Adding books from Project Gutenberg needs the full app with its server. The demo runs only in your browser.')
})


// ---------------------------------------------------------------- librarian (demo)

const STOP_WORDS = new Set(
  ('the and for with that this from about like want book books read reading something some any can you please recommend ' +
    'suggest give find good great short long story stories novel novels me my what which who are was were have has had').split(' '),
)

/**
 * The demo site has no AI. Its "librarian" matches the question's words against the catalogue and says so,
 * so visitors can try the screen without anyone's AI account.
 */
on('GET', '/librarian', () => ({ enabled: true, dailyLimit: null, keywordsOnly: true }))
on('POST', '/librarian', (ctx) => {
  requireViewer(ctx)
  const body = ctx.body as { messages?: { role: string; text: string }[] }
  const question = [...(body.messages ?? [])].reverse().find((m) => m.role === 'user')?.text?.trim() ?? ''
  if (!question) throw badRequest('Ask a question first.')
  const words = question
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w))
  const scored = db()
    .books.map((b) => {
      let score = 0
      for (const w of words) {
        if (lower(b.title).includes(w)) score += 3
        if (lower(b.authors).includes(w)) score += 3
        if (lower(b.genre).includes(w) || lower(b.tags).includes(w) || lower(b.subtitle).includes(w)) score += 1
      }
      return { b, score }
    })
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score || y.b.loanCount - x.b.loanCount || y.b.ratingAvg - x.b.ratingAvg)
    .slice(0, 6)
  const reply = scored.length
    ? `These books in the catalogue match the words in your question (${words.slice(0, 5).join(', ')}).`
    : "Nothing in the catalogue matches those words. Try naming an author, a genre or a subject, like 'Dickens', 'mystery' or 'ships'."
  return { reply, books: scored.map((x) => bookSummary(x.b)) }
})

// ---------------------------------------------------------------- entry point

function json(status: number, body: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const REASONS: Record<number, string> = { 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 409: 'Conflict', 500: 'Internal Server Error', 502: 'Bad Gateway' }

/** Drop-in for fetch() on /api URLs. */
export async function demoFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const s = db()
  const parsed = new URL(url, 'http://demo.local')
  const path = parsed.pathname.replace(/^\/api/, '')
  const method = (init.method ?? 'GET').toUpperCase()
  const headers = new Headers(init.headers)
  const auth = headers.get('Authorization')?.replace(/^Bearer\s+/, '') ?? ''
  const viewerId = /^demo\.(\d+)\./.exec(auth)?.[1]
  const viewer = viewerId ? (s.users.find((u) => u.id === Number(viewerId)) ?? null) : null

  // A short pause so loading states look natural.
  await new Promise((r) => setTimeout(r, 120))

  if (auth && (!viewer || viewer.status !== 'ACTIVE')) {
    return json(401, { status: 401, error: 'Unauthorized', message: 'Please sign in again.' })
  }

  let body: Body = {}
  let form: FormData | null = null
  if (init.body instanceof FormData) form = init.body
  else if (typeof init.body === 'string' && init.body) {
    try {
      body = JSON.parse(init.body) as Body
    } catch {
      return json(400, { status: 400, error: 'Bad Request', message: "The request couldn't be read." })
    }
  }

  runJobs()
  await loadShipped()
  for (const [m, re, handler] of routes) {
    if (m !== method) continue
    const match = re.exec(path)
    if (!match) continue
    try {
      const raw = match[1] ?? ''
      const result = await handler({ method, path, q: parsed.searchParams, body, form, viewer }, Number(raw), raw)
      if (method !== 'GET') save()
      if (result instanceof Response) return result
      if (result === NO_CONTENT) return new Response(null, { status: 204 })
      if (result && typeof result === 'object' && CREATED in result) return json(201, (result as unknown as { body: unknown }).body)
      return json(200, result)
    } catch (e) {
      if (e instanceof HttpError) {
        return json(e.status, { status: e.status, error: REASONS[e.status] ?? 'Error', message: e.message, fieldErrors: e.fieldErrors })
      }
      console.error(e)
      return json(500, { status: 500, error: 'Internal Server Error', message: 'Something went wrong in the demo. Try resetting the demo data.' })
    }
  }
  const known = routes.some(([, re]) => re.test(path))
  return known
    ? json(405, { status: 405, error: 'Method Not Allowed', message: 'This action isn’t supported here.' })
    : json(404, { status: 404, error: 'Not Found', message: 'Not found.' })
}
