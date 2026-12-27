import type { Hono } from 'hono'
import { isStaff, type User } from '../context'
import type { Db } from '../db'
import { count, one } from '../db'
import { badRequest, conflict, forbidden, notFound, notFoundMsg } from '../errors'
import type { AppEnv } from '../http'
import { deps, readJson, signedIn, staff, type Ctx } from '../http'
import {
  FINE_SELECT, HOLD_SELECT, LOAN_SELECT, USER_SELECT, borrowProblem, checkCanBorrow, daysOverdue, fineById, fineDto, holdById, holdDto,
  loadSettings, loanById, loanDto, makeReady, money, renewProblems, notify, overdueFine, page, readyIfFree, record, releaseCopy, unpaidTotal, fromCents,
  type Settings,
} from '../model'
import { expireHolds } from '../jobs'
import { plusDays } from '../time'
import { Check, blankToNull, clamp, idParam, intParam } from '../validate'

/** How the reservation queue can be ordered. The default keeps each book's line in the order people joined it. */
const HOLD_SORTS: Record<string, string> = {
  queue: "case h.status when 'READY' then 0 when 'WAITING' then 1 else 2 end, h.placed_at, h.id",
  oldest: 'h.placed_at, h.id',
  newest: 'h.placed_at desc, h.id desc',
  expiring: 'h.expires_at nulls last, h.placed_at, h.id',
  book: 'lower(b.title), h.placed_at, h.id',
}

const FINE_REASONS = ['OVERDUE', 'LOST', 'DAMAGE', 'OTHER'] as const
const days = (n: number) => `${n}${n === 1 ? ' day' : ' days'}`

async function lockUser(db: Db, id: number) {
  return one<User>(db, 'select * from users where id = $1 for update', [id])
}

type CopyRow = { id: number; book_id: number; status: string; title: string; barcode: string }

/** Why this copy can't go to this member, judged by the copy alone, or null when it can. */
async function copyProblem(db: Db, member: User, copy: CopyRow): Promise<string | null> {
  switch (copy.status) {
    case 'AVAILABLE':
      return null
    case 'ON_HOLD_SHELF': {
      const reserved = await one(db,
        "select h.member_id, u.full_name from holds h join users u on u.id = h.member_id where h.copy_id = $1 and h.status = 'READY' limit 1",
        [copy.id])
      return reserved && reserved.member_id !== member.id ? `This copy is on the hold shelf for ${reserved.full_name}.` : null
    }
    case 'ON_LOAN':
      return 'This copy is already on loan. Return it first.'
    default:
      return `This copy is marked ${String(copy.status).toLowerCase().replace(/_/g, ' ')} and can't be lent.`
  }
}

/**
 * Every reason this member can't take this copy right now, in the order the desk has always checked them. The
 * issue preview shows them all; lending stops at the first.
 */
async function lendProblems(db: Db, member: User, copy: CopyRow, s: Settings): Promise<string[]> {
  const problems: string[] = []
  const borrow = await borrowProblem(db, member, s)
  if (borrow !== null) problems.push(borrow)
  const active = await count(db, "select count(*) as n from loans where member_id = $1 and status = 'ACTIVE'", [member.id])
  if (active >= s.maxActiveLoans) problems.push(`${member.full_name} already has ${active} books out, the most allowed.`)
  const byCopy = await copyProblem(db, member, copy)
  if (byCopy !== null) problems.push(byCopy)
  else if ((await count(db,
    "select count(*) as n from loans l join copies c on c.id = l.copy_id where c.book_id = $1 and l.member_id = $2 and l.status = 'ACTIVE'",
    [copy.book_id, member.id])) > 0) {
    problems.push(`${member.full_name} already has a copy of this book on loan.`)
  }
  return problems
}

/** Lends a copy to a member, following the same rules as the desk always has. Returns the new loan's id. */
async function lend(db: Db, member: User, copyId: number, actor: User, s: Settings, now: Date): Promise<number> {
  const copy = (await one<CopyRow>(db, 'select c.*, b.title from copies c join books b on b.id = c.book_id where c.id = $1 for update', [copyId]))!
  const problems = await lendProblems(db, member, copy, s)
  if (problems.length > 0) throw conflict(problems[0])
  const memberHold = await one(db,
    "select * from holds where book_id = $1 and member_id = $2 and status in ('WAITING', 'READY') order by id limit 1 for update",
    [copy.book_id, member.id])
  // Fulfil the member's own hold on this book; if they took a different copy than the reserved one,
  // the reserved copy goes on to the next person in line.
  if (memberHold) {
    await db.query("update holds set status = 'FULFILLED', copy_id = null where id = $1", [memberHold.id])
    if (memberHold.copy_id !== null && memberHold.copy_id !== copy.id) {
      await db.query("update copies set status = 'AVAILABLE' where id = $1", [memberHold.copy_id])
      await releaseCopy(db, memberHold.copy_id, s, now)
    }
  }
  const loan = await one<{ id: number }>(db,
    `insert into loans (copy_id, member_id, checked_out_at, due_at, status, renewals, issued_by)
     values ($1, $2, $3, $4, 'ACTIVE', 0, $5) returning id`,
    [copy.id, member.id, now, plusDays(now, s.loanDays), actor.id])
  await db.query("update copies set status = 'ON_LOAN' where id = $1", [copy.id])
  await db.query('update books set loan_count = loan_count + 1 where id = $1', [copy.book_id])
  await record(db, actor, 'CHECKOUT', `checked out ${copy.title} to ${member.full_name}`, now, { type: 'BOOK', id: copy.book_id })
  return loan!.id
}

async function newFine(db: Db, memberId: number, loanId: number | null, cents: number, reason: string, note: string | null, now: Date) {
  const r = await one<{ id: number }>(db,
    "insert into fines (member_id, loan_id, amount, reason, status, note, created_at) values ($1, $2, $3, $4, 'UNPAID', $5, $6) returning id",
    [memberId, loanId, money(cents), reason, note, now])
  return r!.id
}

type ReturnOptions = { condition: 'GOOD' | 'DAMAGED'; damageCents: number | null; note: string | null }

const GOOD_RETURN: ReturnOptions = { condition: 'GOOD', damageCents: null, note: null }

/** Reads the optional return details: how the copy came back, and a damage charge the desk decided on. */
function readReturnOptions(body: unknown, withBarcode: boolean): ReturnOptions & { barcode: string | null } {
  if (body === null && !withBarcode) return { ...GOOD_RETURN, barcode: null }
  const v = new Check(body)
  const barcode = withBarcode ? v.str('barcode', { required: 'Scan or type a barcode', max: 30 }) : null
  const condition = v.oneOf('condition', ['GOOD', 'DAMAGED'] as const) ?? 'GOOD'
  const damageCents = v.money('damageCharge', { min: 0.01, minMsg: 'Enter an amount above zero, or leave it empty' })
  const note = blankToNull(v.str('note', { max: 500 }))
  if (damageCents !== null && condition !== 'DAMAGED') v.fail('damageCharge', 'A damage charge only goes with a damaged return')
  v.done()
  return { barcode, condition, damageCents, note }
}

async function doReturn(db: Db, loanId: number, actor: User, s: Settings, now: Date, opts: ReturnOptions = GOOD_RETURN) {
  const loan = await one(db,
    `select l.*, c.book_id, c.barcode, b.title, u.full_name from loans l join copies c on c.id = l.copy_id join books b on b.id = c.book_id
     join users u on u.id = l.member_id where l.id = $1 for update of l`, [loanId])
  if (!loan) throw notFound('Loan')
  if (loan.status !== 'ACTIVE') throw conflict('This loan has already ended.')
  await db.query("update loans set returned_at = $2, status = 'RETURNED', returned_by = $3, return_condition = $4 where id = $1",
    [loanId, now, actor.id, opts.condition])
  let fineId: number | null = null
  const amount = overdueFine(s, loan.due_at, now)
  if (amount > 0) {
    const late = daysOverdue(loan.due_at, now)
    fineId = await newFine(db, loan.member_id, loanId, amount, 'OVERDUE', `${days(late)} late`, now)
    await notify(db, loan.member_id, 'FINE', `Late fee for ${loan.title}`,
      `A fine of ${money(amount)} ${s.currency} was added because the book came back ${days(late)} late.`, '/account', now)
  }
  let damageFineId: number | null = null
  let ready: { id: number; member_id: number } | null = null
  if (opts.condition === 'DAMAGED') {
    // A damaged copy goes to the repair shelf, not to the next person waiting.
    await db.query("update copies set status = 'DAMAGED' where id = $1", [loan.copy_id])
    if (opts.damageCents !== null) {
      damageFineId = await newFine(db, loan.member_id, loanId, opts.damageCents, 'DAMAGE', opts.note ?? `Damaged copy ${loan.barcode}`, now)
      await notify(db, loan.member_id, 'FINE', `Damage charge for ${loan.title}`,
        `A charge of ${money(opts.damageCents)} ${s.currency} was added because the book came back damaged.`, '/account', now)
    }
  } else {
    ready = await releaseCopy(db, loan.copy_id, s, now)
  }
  await record(db, actor, 'RETURN', `checked in ${loan.title} from ${loan.full_name}${opts.condition === 'DAMAGED' ? ' (damaged)' : ''}`, now,
    { type: 'BOOK', id: loan.book_id })
  let holdReadyFor = null
  if (ready) {
    const m = await one<{ full_name: string }>(db, 'select full_name from users where id = $1', [ready.member_id])
    holdReadyFor = { holdId: ready.id, memberName: m?.full_name ?? '' }
  }
  return {
    loan: await loanById(db, loanId, s, now),
    fine: fineId === null ? null : await fineById(db, fineId),
    damageFine: damageFineId === null ? null : await fineById(db, damageFineId),
    holdReadyFor,
  }
}

/** Reads who is borrowing and which copy, the same way for the preview and the checkout itself. */
function readCheckout(body: unknown) {
  const v = new Check(body)
  const memberId = v.int('memberId')
  const card = v.str('cardNumber', { max: 20 })
  const barcode = v.str('barcode', { required: 'Scan or type a barcode', max: 30 })
  v.done()
  return { memberId, card, barcode: barcode! }
}

async function findMember(db: Db, memberId: number | null, card: string | null, lock: boolean): Promise<User> {
  let id = memberId
  if (id === null) {
    if (card === null || card.trim() === '') throw badRequest('Choose a member or scan their library card.')
    const found = await one<{ id: number }>(db, 'select id from users where lower(card_number) = $1', [card.trim().toLowerCase()])
    if (!found) throw notFoundMsg('No member has this card number.')
    id = found.id
  }
  const member = lock ? await lockUser(db, id) : await one<User>(db, 'select * from users where id = $1', [id])
  if (!member) throw notFound('Member')
  return member
}

async function findCopy(db: Db, barcode: string) {
  const copy = await one(db,
    `select c.*, b.title, b.authors, b.cover_url from copies c join books b on b.id = c.book_id where lower(c.barcode) = $1`,
    [barcode.trim().toLowerCase()])
  if (!copy) throw notFoundMsg('No copy has this barcode.')
  return copy
}

/** The one active loan of the copy with this barcode, for returns. */
async function activeLoanByBarcode(db: Db, barcode: string) {
  const copy = await one<{ id: number }>(db, 'select id from copies where lower(barcode) = $1', [barcode.trim().toLowerCase()])
  if (!copy) throw notFoundMsg('No copy has this barcode.')
  const loan = await one<{ id: number }>(db, "select id from loans where copy_id = $1 and status = 'ACTIVE' order by id limit 1", [copy.id])
  if (!loan) throw conflict("This copy isn't on loan.")
  return loan.id
}

const LOAN_SORTS: Record<string, string> = {
  due: 'l.due_at',
  checkedOut: 'l.checked_out_at',
  returned: 'l.returned_at',
  title: 'lower(b.title)',
  member: 'lower(u.full_name)',
}

const RETURN_CONDITIONS = ['GOOD', 'DAMAGED', 'LOST']
const LOAN_DATES: Record<string, string> = { checkedOut: 'l.checked_out_at', due: 'l.due_at', returned: 'l.returned_at' }

/**
 * A date filter for the transaction history: which date to look at (issued, due or returned) and an optional start
 * and end. The browser sends exact instants (the start of the first day and the start of the day after the last one
 * in the librarian's own time zone), so the server never has to guess a time zone.
 */
function dateRange(dates: string | undefined, from: string | undefined, to: string | undefined) {
  const key = dates && dates !== '' ? dates : 'checkedOut'
  if (!Object.hasOwn(LOAN_DATES, key)) throw badRequest('Choose issued, due or returned for the dates.')
  const read = (v: string | undefined, label: string) => {
    if (v === undefined || v.trim() === '') return null
    const d = new Date(v)
    if (Number.isNaN(d.getTime())) throw badRequest(`The ${label} date isn't a date.`)
    return d
  }
  const start = read(from, 'start')
  const end = read(to, 'end')
  if (start && end && start.getTime() > end.getTime()) throw badRequest('The start date is after the end date.')
  return { column: LOAN_DATES[key], from: start, to: end }
}

export function circulationRoutes(app: Hono<AppEnv>) {
  // ---- loans ----

  /** Every librarian who has issued or checked in a loan, for the transaction history's librarian filter. */
  app.get('/api/loans/librarians', async (c) => {
    staff(c)
    const { db } = deps(c)
    const rows = await db.query(
      `select u.id, u.full_name from users u
       where exists (select 1 from loans l where l.issued_by = u.id or l.returned_by = u.id)
       order by lower(u.full_name), u.id`)
    return c.json(rows.map((r) => ({ id: Number(r.id), fullName: r.full_name as string })))
  })

  app.get('/api/loans', async (c) => {
    staff(c)
    const { db, now } = deps(c)
    const st = (c.req.query('status') ?? 'ACTIVE').toUpperCase()
    const memberId = intParam(c.req.query('memberId'), null)
    const q = c.req.query('q')
    const pageNo = Math.max(intParam(c.req.query('page'), 0), 0)
    const size = clamp(intParam(c.req.query('size'), 20))
    const at = now()
    const where: string[] = []
    const params: unknown[] = []
    const add = (v: unknown) => {
      params.push(v)
      return `$${params.length}`
    }
    switch (st) {
      case 'ALL':
        break
      case 'OVERDUE':
        where.push(`l.status = 'ACTIVE' and l.due_at < ${add(at)}`)
        break
      case 'RETURNED':
      case 'LOST':
        where.push(`l.status = '${st}'`)
        break
      default:
        where.push("l.status = 'ACTIVE'")
    }
    if (memberId !== null) where.push(`l.member_id = ${add(memberId)}`)
    const bookId = intParam(c.req.query('bookId'), null)
    if (bookId !== null) where.push(`b.id = ${add(bookId)}`)
    const librarianId = intParam(c.req.query('librarianId'), null)
    if (librarianId !== null) {
      const p = add(librarianId)
      where.push(`(l.issued_by = ${p} or l.returned_by = ${p})`)
    }
    const condition = (c.req.query('condition') ?? '').toUpperCase()
    if (condition !== '') {
      if (!RETURN_CONDITIONS.includes(condition)) throw badRequest('Choose Good, Damaged or Lost for how the book came back.')
      where.push(`l.return_condition = ${add(condition)}`)
    }
    const range = dateRange(c.req.query('dates'), c.req.query('from'), c.req.query('to'))
    if (range.from) where.push(`${range.column} >= ${add(range.from)}`)
    if (range.to) where.push(`${range.column} < ${add(range.to)}`)
    if (q && q.trim() !== '') {
      const p = add(`%${q.trim().toLowerCase()}%`)
      // A transaction reference from a receipt (TX-000123) finds that loan.
      const ref = /^tx-?0*(\d{1,12})$/i.exec(q.trim())
      const byRef = ref ? ` or l.id = ${add(Number(ref[1]))}` : ''
      where.push(`(lower(b.title) like ${p} or lower(u.full_name) like ${p} or lower(c.barcode) like ${p} or lower(u.card_number) like ${p}${byRef})`)
    }
    const filter = where.length ? ` where ${where.join(' and ')}` : ''
    const sortKey = c.req.query('sort') ?? ''
    const dir = (c.req.query('dir') ?? '').toLowerCase() === 'asc' ? 'asc' : 'desc'
    const order = Object.hasOwn(LOAN_SORTS, sortKey)
      ? `${LOAN_SORTS[sortKey]} ${dir} nulls last, l.id ${dir}`
      : st === 'ACTIVE' || st === 'OVERDUE' || !['ALL', 'RETURNED', 'LOST'].includes(st)
        ? 'l.due_at asc, l.id asc' : 'l.checked_out_at desc, l.id desc'
    const total = await count(db,
      `select count(*) as n from loans l join copies c on c.id = l.copy_id join books b on b.id = c.book_id join users u on u.id = l.member_id${filter}`,
      params)
    const rows = await db.query(`${LOAN_SELECT}${filter} order by ${order} limit ${size} offset ${pageNo * size}`, params)
    const s = await loadSettings(db)
    return c.json(page(rows.map((r) => loanDto(r, s, at)), pageNo, size, total))
  })

  /** Everything the desk needs to confirm an issue, without changing anything. The checkout itself checks again. */
  app.post('/api/loans/checkout/preview', async (c) => {
    staff(c)
    const { db, now } = deps(c)
    const { memberId, card, barcode } = readCheckout(await readJson(c))
    const member = await findMember(db, memberId, card, false)
    const copy = await findCopy(db, barcode)
    const s = await loadSettings(db)
    const at = now()
    const problems = await lendProblems(db, member, copy as CopyRow, s)
    const m = (await one(db, `${USER_SELECT('$2')} where u.id = $1`, [member.id, at]))!
    const fulfilsHold = (await count(db,
      "select count(*) as n from holds where book_id = $1 and member_id = $2 and status in ('WAITING', 'READY')", [copy.book_id, member.id])) > 0
    return c.json({
      member: {
        id: m.id,
        fullName: m.full_name,
        cardNumber: m.card_number,
        status: m.status,
        activeLoans: Number(m.active_loans),
        overdueLoans: Number(m.overdue_loans),
        outstandingFines: fromCents(await unpaidTotal(db, member.id)),
      },
      copy: {
        id: copy.id,
        barcode: copy.barcode,
        status: copy.status,
        shelfLocation: copy.shelf_location,
        bookId: copy.book_id,
        bookTitle: copy.title,
        bookAuthors: copy.authors,
        coverUrl: copy.cover_url,
      },
      dueAt: plusDays(at, s.loanDays),
      loanDays: s.loanDays,
      maxActiveLoans: s.maxActiveLoans,
      fulfilsHold,
      problems,
    })
  })

  app.post('/api/loans/checkout', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const { memberId, card, barcode } = readCheckout(await readJson(c))
    const loan = await db.tx(async (tx) => {
      const member = await findMember(tx, memberId, card, true)
      const copy = await findCopy(tx, barcode)
      const s = await loadSettings(tx)
      const id = await lend(tx, member, copy.id, actor, s, now())
      return loanById(tx, id, s, now())
    })
    return c.json(loan, 201)
  })

  /** One loan with its renewals and charges, for the transaction history and receipts. Members see only their own. */
  app.get('/api/loans/:id', async (c) => {
    const viewer = signedIn(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    const r = await one(db, `${LOAN_SELECT} where l.id = $1`, [id])
    if (!r || (!isStaff(viewer) && r.member_id !== viewer.id)) throw notFound('Loan')
    const s = await loadSettings(db)
    const renewals = await db.query(
      `select r.*, u.full_name as renewed_by_name from loan_renewals r left join users u on u.id = r.renewed_by
       where r.loan_id = $1 order by r.renewed_at, r.id`, [id])
    const fines = await db.query(`${FINE_SELECT} where f.loan_id = $1 order by f.created_at, f.id`, [id])
    return c.json({
      ...loanDto(r, s, now()),
      renewalHistory: renewals.map((x) => ({
        renewedAt: x.renewed_at,
        renewedByName: x.renewed_by_name ?? null,
        byMember: x.renewed_by === r.member_id,
        oldDueAt: x.old_due_at,
        newDueAt: x.new_due_at,
      })),
      fines: fines.map(fineDto),
    })
  })

  /** Whether a loan can be renewed, every reason it can't, and the due date a renewal would give. Changes nothing. */
  app.get('/api/loans/:id/renewal', async (c) => {
    const actor = signedIn(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    const r = await one(db, `${LOAN_SELECT} where l.id = $1`, [id])
    if (!r || (!isStaff(actor) && r.member_id !== actor.id)) throw notFound('Loan')
    const s = await loadSettings(db)
    const at = now()
    const problems = renewProblems(r, s, at)
    return c.json({
      loan: loanDto(r, s, at),
      eligible: problems.length === 0,
      problems,
      newDueAt: r.status === 'ACTIVE' ? plusDays(r.due_at, s.renewalDays) : null,
      renewalDays: s.renewalDays,
      renewalsLeft: Math.max(0, s.maxRenewals - r.renewals),
      waitingHolds: Number(r.waiting_holds),
    })
  })

  app.post('/api/loans/:id/renew', async (c) => {
    const actor = signedIn(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    const loan = await db.tx(async (tx) => {
      const r = await one(tx, `${LOAN_SELECT} where l.id = $1 for update of l`, [id])
      if (!r) throw notFound('Loan')
      const own = r.member_id === actor.id
      if (!isStaff(actor) && !own) throw notFound('Loan')
      const s = await loadSettings(tx)
      const at = now()
      const problems = renewProblems(r, s, at)
      if (problems.length > 0) throw conflict(problems[0])
      const newDue = plusDays(r.due_at, s.renewalDays)
      await tx.query('update loans set due_at = $2, renewals = renewals + 1, due_soon_notified = false where id = $1', [id, newDue])
      await tx.query('insert into loan_renewals (loan_id, renewed_by, renewed_at, old_due_at, new_due_at) values ($1, $2, $3, $4, $5)',
        [id, actor.id, at, r.due_at, newDue])
      await record(tx, actor, 'RENEW', own ? `renewed ${r.book_title}` : `renewed ${r.book_title} for ${r.member_name}`, at,
        { type: 'BOOK', id: r.book_id })
      return loanById(tx, id, s, at)
    })
    return c.json(loan)
  })

  app.post('/api/loans/:id/return', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    const opts = readReturnOptions(await readJson(c), false)
    return c.json(await db.tx(async (tx) => doReturn(tx, id, actor, await loadSettings(tx), now(), opts)))
  })

  /** What a return would do (the late fee is worked out here, not in the browser), without changing anything. */
  app.post('/api/loans/return/preview', async (c) => {
    staff(c)
    const { db, now } = deps(c)
    const v = new Check(await readJson(c))
    const barcode = v.str('barcode', { required: 'Scan or type a barcode', max: 30 })
    v.done()
    const loanId = await activeLoanByBarcode(db, barcode!)
    const s = await loadSettings(db)
    const at = now()
    const r = (await one(db, `${LOAN_SELECT} where l.id = $1`, [loanId]))!
    const next = await one<{ full_name: string }>(db,
      `select u.full_name from holds h join users u on u.id = h.member_id
       where h.book_id = $1 and h.status = 'WAITING' order by h.placed_at, h.id limit 1`, [r.book_id])
    return c.json({
      loan: loanDto(r, s, at),
      daysLate: daysOverdue(r.due_at, at),
      overdueFine: fromCents(overdueFine(s, r.due_at, at)),
      nextInLine: next?.full_name ?? null,
    })
  })

  app.post('/api/loans/return', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const { barcode, ...opts } = readReturnOptions(await readJson(c), true)
    return c.json(await db.tx(async (tx) => {
      const loanId = await activeLoanByBarcode(tx, barcode!)
      return doReturn(tx, loanId, actor, await loadSettings(tx), now(), opts)
    }))
  })

  app.post('/api/loans/:id/lost', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    return c.json(await db.tx(async (tx) => {
      const l = await one(tx,
        `select l.*, c.barcode, c.book_id, b.title, u.full_name from loans l join copies c on c.id = l.copy_id join books b on b.id = c.book_id
         join users u on u.id = l.member_id where l.id = $1 for update of l`, [id])
      if (!l) throw notFound('Loan')
      if (l.status !== 'ACTIVE') throw conflict('This loan has already ended.')
      const s = await loadSettings(tx)
      const at = now()
      await tx.query("update loans set status = 'LOST', returned_at = $2, returned_by = $3, return_condition = 'LOST' where id = $1", [id, at, actor.id])
      await tx.query("update copies set status = 'LOST' where id = $1", [l.copy_id])
      if (s.lostItemFee > 0) {
        await newFine(tx, l.member_id, id, s.lostItemFee, 'LOST', `Lost copy ${l.barcode}`, at)
        await notify(tx, l.member_id, 'FINE', `Lost item fee for ${l.title}`,
          `A replacement fee of ${money(s.lostItemFee)} ${s.currency} was added.`, '/account', at)
      }
      await record(tx, actor, 'LOST', `marked ${l.title} lost by ${l.full_name}`, at, { type: 'BOOK', id: l.book_id })
      return loanById(tx, id, s, at)
    }))
  })

  // ---- holds ----

  /** Counts for the reservations workspace, from the holds table itself. */
  app.get('/api/holds/summary', async (c) => {
    staff(c)
    const { db, now } = deps(c)
    const at = now()
    const r = (await one(db,
      `select
         count(*) filter (where status = 'WAITING') as waiting,
         count(*) filter (where status = 'READY') as ready,
         count(*) filter (where status = 'READY' and expires_at < $1) as expiring,
         count(*) filter (where status = 'EXPIRED') as expired,
         count(*) filter (where status = 'CANCELLED') as cancelled,
         count(*) filter (where status = 'FULFILLED') as fulfilled,
         count(*) filter (where ready_at is not null and ready_at >= $2) as measured,
         avg(extract(epoch from (ready_at - placed_at))) filter (where ready_at is not null and ready_at >= $2) as avg_wait
       from holds`, [plusDays(at, 1), plusDays(at, -90)]))!
    const measured = Number(r.measured)
    return c.json({
      waiting: Number(r.waiting),
      ready: Number(r.ready),
      active: Number(r.waiting) + Number(r.ready),
      expiringWithinDay: Number(r.expiring),
      expired: Number(r.expired),
      cancelled: Number(r.cancelled),
      fulfilled: Number(r.fulfilled),
      averageWaitDays: measured > 0 ? Math.round((Number(r.avg_wait) / 86400) * 10) / 10 : null,
      waitSample: measured,
    })
  })

  app.get('/api/holds', async (c) => {
    staff(c)
    const { db } = deps(c)
    const status = (c.req.query('status') ?? '').toUpperCase()
    const memberId = intParam(c.req.query('memberId'), null)
    const q = (c.req.query('q') ?? '').trim().toLowerCase()
    const sort = c.req.query('sort') || 'queue'
    if (!Object.hasOwn(HOLD_SORTS, sort)) throw badRequest("The request couldn't be read. Please check the values and try again.")
    const pageNo = Math.max(intParam(c.req.query('page'), 0), 0)
    const size = clamp(intParam(c.req.query('size'), 20))
    const statuses = status === 'WAITING' || status === 'READY' || status === 'FULFILLED' || status === 'CANCELLED' || status === 'EXPIRED'
      ? [status]
      : status === 'ALL' ? ['WAITING', 'READY', 'FULFILLED', 'CANCELLED', 'EXPIRED'] : ['WAITING', 'READY']
    const params: unknown[] = [statuses]
    let filter = ' where h.status = any($1::text[])'
    if (memberId !== null) {
      params.push(memberId)
      filter += ` and h.member_id = $${params.length}`
    }
    if (q) {
      params.push(`%${q}%`)
      const p = `$${params.length}`
      filter += ` and (lower(b.title) like ${p} or lower(b.authors) like ${p} or lower(u.full_name) like ${p} or lower(u.card_number) like ${p})`
    }
    const total = await count(db, `select count(*) as n from holds h join books b on b.id = h.book_id join users u on u.id = h.member_id${filter}`, params)
    const rows = await db.query(`${HOLD_SELECT}${filter} order by ${HOLD_SORTS[sort]} limit ${size} offset ${pageNo * size}`, params)
    return c.json(page(rows.map(holdDto), pageNo, size, total))
  })

  /**
   * Puts a waiting hold on the hold shelf when it is first in line and a copy is free. Never skips the queue: when
   * someone is ahead or no copy is on the shelf, it says so and changes nothing.
   */
  app.post('/api/holds/:id{[0-9]+}/ready', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    const hold = await db.tx(async (tx) => {
      const h = await one(tx,
        'select h.*, b.title, u.full_name from holds h join books b on b.id = h.book_id join users u on u.id = h.member_id where h.id = $1 for update of h',
        [id])
      if (!h) throw notFound('Hold')
      if (h.status !== 'WAITING') throw conflict(h.status === 'READY' ? 'This hold is already on the hold shelf.' : 'This hold is no longer active.')
      const ahead = await count(tx,
        "select count(*) as n from holds where book_id = $1 and status = 'WAITING' and (placed_at < $2 or (placed_at = $2 and id < $3))",
        [h.book_id, h.placed_at, h.id])
      if (ahead > 0) throw conflict(`${ahead === 1 ? 'Another member is' : `${ahead} members are`} ahead in the queue for ${h.title}.`)
      const free = await one<{ id: number }>(tx,
        "select id from copies where book_id = $1 and status = 'AVAILABLE' order by id limit 1 for update", [h.book_id])
      if (!free) throw conflict(`No copy of ${h.title} is on the shelf right now. The hold moves up by itself when one comes back.`)
      const s = await loadSettings(tx)
      await makeReady(tx, h.id, h.book_id, h.member_id, free.id, s, now())
      await record(tx, actor, 'HOLD_READY', `put ${h.title} on the hold shelf for ${h.full_name}`, now(), { type: 'BOOK', id: h.book_id })
      return holdById(tx, h.id)
    })
    return c.json(hold)
  })

  /** Expires every ready hold whose pickup time has passed, now rather than at the next scheduled run. */
  app.post('/api/holds/expire', async (c) => {
    staff(c)
    return c.json({ expired: await expireHolds(deps(c)) })
  })

  app.post('/api/holds', async (c) => {
    const actor = signedIn(c)
    const { db, now } = deps(c)
    const v = new Check(await readJson(c))
    const bookId = v.int('bookId', { required: 'Choose a book' })
    const memberId = v.int('memberId')
    v.done()
    const hold = await db.tx(async (tx) => {
      let member: User = (await lockUser(tx, actor.id))!
      if (memberId !== null && memberId !== actor.id) {
        if (!isStaff(actor)) throw forbidden('You can only place holds for yourself.')
        const m = await lockUser(tx, memberId)
        if (!m) throw notFound('Member')
        member = m
      }
      const book = await one(tx, 'select id, title from books where id = $1 for update', [bookId])
      if (!book) throw notFound('Book')
      const s = await loadSettings(tx)
      await checkCanBorrow(tx, member, s)
      const self = member.id === actor.id
      if ((await count(tx, "select count(*) as n from holds where book_id = $1 and member_id = $2 and status in ('WAITING', 'READY')", [book.id, member.id])) > 0) {
        throw conflict(self ? 'You already have a hold on this book.' : `${member.full_name} already has a hold on this book.`)
      }
      if ((await count(tx,
        "select count(*) as n from loans l join copies c on c.id = l.copy_id where c.book_id = $1 and l.member_id = $2 and l.status = 'ACTIVE'",
        [book.id, member.id])) > 0) {
        throw conflict(self ? 'You already have this book on loan.' : `${member.full_name} already has this book on loan.`)
      }
      if ((await count(tx, "select count(*) as n from copies where book_id = $1 and status not in ('LOST', 'WITHDRAWN')", [book.id])) === 0) {
        throw conflict('The library has no copies of this book to reserve.')
      }
      const at = now()
      const h = await one<{ id: number }>(tx,
        "insert into holds (book_id, member_id, status, placed_at) values ($1, $2, 'WAITING', $3) returning id", [book.id, member.id, at])
      await readyIfFree(tx, h!.id, book.id, member.id, at, s, at)
      const placed = await holdById(tx, h!.id)
      if (placed?.status === 'WAITING') {
        await notify(tx, member.id, 'HOLD_PLACED', `On hold: ${book.title}`,
          `You're number ${placed.position} in line. We'll let you know when a copy is ready to collect.`, `/books/${book.id}`, at)
      }
      await record(tx, actor, 'HOLD_PLACED', self ? `placed a hold on ${book.title}` : `placed a hold on ${book.title} for ${member.full_name}`, at, { type: 'BOOK', id: book.id })
      return holdById(tx, h!.id)
    })
    return c.json(hold, 201)
  })

  app.delete('/api/holds/:id', async (c) => {
    await cancelHold(c, null)
    return c.body(null, 204)
  })

  /** Cancels a hold with an optional reason. When staff cancel a member's hold, the member is told why. */
  app.post('/api/holds/:id{[0-9]+}/cancel', async (c) => {
    const v = new Check((await readJson(c)) ?? {})
    const reason = v.str('reason', { max: 200, maxMsg: 'Keep the reason under 200 characters' })
    v.done()
    await cancelHold(c, reason ? reason.trim() : null)
    return c.json(await holdById(deps(c).db, idParam(c.req.param('id'))))
  })

  async function cancelHold(c: Ctx, reason: string | null) {
    const actor = signedIn(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    await db.tx(async (tx) => {
      const h = await one(tx,
        `select h.*, b.title, u.full_name from holds h join books b on b.id = h.book_id join users u on u.id = h.member_id
         where h.id = $1 for update of h`, [id])
      if (!h) throw notFound('Hold')
      if (!isStaff(actor) && h.member_id !== actor.id) throw notFound('Hold')
      if (h.status !== 'WAITING' && h.status !== 'READY') throw conflict('This hold is no longer active.')
      await tx.query("update holds set status = 'CANCELLED', copy_id = null where id = $1", [id])
      if (h.copy_id !== null) {
        await tx.query("update copies set status = 'AVAILABLE' where id = $1", [h.copy_id])
        await releaseCopy(tx, h.copy_id, await loadSettings(tx), now())
      }
      const own = h.member_id === actor.id
      await record(tx, actor, 'HOLD_CANCELLED', own
        ? `cancelled a hold on ${h.title}`
        : `cancelled ${h.full_name}'s hold on ${h.title}${reason ? `: ${reason}` : ''}`, now(), { type: 'BOOK', id: h.book_id })
      if (!own) {
        await notify(tx, h.member_id, 'HOLD_CANCELLED', `Hold cancelled: ${h.title}`,
          reason ? `The library cancelled your hold. Reason: ${reason}` : 'The library cancelled your hold. Ask at the desk if you have questions.', `/books/${h.book_id}`, now())
      }
    })
  }

  app.post('/api/holds/:id/checkout', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    const loan = await db.tx(async (tx) => {
      const h = await one(tx, 'select * from holds where id = $1 for update', [id])
      if (!h) throw notFound('Hold')
      if (h.status !== 'READY' || h.copy_id === null) throw conflict("This hold isn't ready for pickup yet.")
      const member = (await lockUser(tx, h.member_id))!
      const s = await loadSettings(tx)
      const loanId = await lend(tx, member, h.copy_id, actor, s, now())
      return loanById(tx, loanId, s, now())
    })
    return c.json(loan, 201)
  })

  // ---- fines ----

  app.get('/api/fines', async (c) => {
    staff(c)
    const { db } = deps(c)
    const st = (c.req.query('status') ?? 'UNPAID').toUpperCase()
    const memberId = intParam(c.req.query('memberId'), null)
    const pageNo = Math.max(intParam(c.req.query('page'), 0), 0)
    const size = clamp(intParam(c.req.query('size'), 20))
    const where: string[] = []
    const params: unknown[] = []
    if (st !== 'ALL') {
      params.push(['UNPAID', 'PAID', 'WAIVED'].includes(st) ? st : 'UNPAID')
      where.push(`f.status = $${params.length}`)
    }
    if (memberId !== null) {
      params.push(memberId)
      where.push(`f.member_id = $${params.length}`)
    }
    const filter = where.length ? ` where ${where.join(' and ')}` : ''
    const total = await count(db, `select count(*) as n from fines f${filter}`, params)
    const rows = await db.query(`${FINE_SELECT}${filter} order by f.created_at desc, f.id desc limit ${size} offset ${pageNo * size}`, params)
    return c.json(page(rows.map(fineDto), pageNo, size, total))
  })

  app.post('/api/fines', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const v = new Check(await readJson(c))
    const memberId = v.int('memberId', { required: 'Choose a member' })
    const amount = v.money('amount', { required: 'Enter an amount', min: 0.01, minMsg: 'Enter an amount above zero' })
    const reason = v.oneOf('reason', FINE_REASONS, 'Choose a reason')
    const note = v.str('note', { max: 500 })
    v.done()
    const fine = await db.tx(async (tx) => {
      const member = await one<User>(tx, 'select * from users where id = $1', [memberId])
      if (!member) throw notFound('Member')
      const at = now()
      const cleanNote = blankToNull(note)
      const id = await newFine(tx, member.id, null, amount!, reason!, cleanNote, at)
      const s = await loadSettings(tx)
      await notify(tx, member.id, 'FINE', 'New charge on your account',
        `A charge of ${money(amount!)} ${s.currency} was added${cleanNote === null ? '.' : `: ${cleanNote}`}`, '/account', at)
      await record(tx, actor, 'FINE_ADDED', `charged ${member.full_name} ${money(amount!)} ${s.currency}`, at, { type: 'MEMBER', id: member.id })
      return fineById(tx, id)
    })
    return c.json(fine, 201)
  })

  async function settle(db: Db, id: number, actor: User, how: 'PAID' | 'WAIVED', note: string | null, now: Date) {
    return db.tx(async (tx) => {
      const f = await one(tx, 'select f.*, u.full_name from fines f join users u on u.id = f.member_id where f.id = $1 for update of f', [id])
      if (!f) throw notFound('Fine')
      if (f.status !== 'UNPAID') throw conflict('This fine is already settled.')
      const s = await loadSettings(tx)
      const amount = money(Math.round(Number(f.amount) * 100))
      if (how === 'PAID') {
        await tx.query("update fines set status = 'PAID', resolved_at = $2 where id = $1", [id, now])
        await record(tx, actor, 'FINE_PAID', `took a payment of ${amount} ${s.currency} from ${f.full_name}`, now, { type: 'MEMBER', id: f.member_id })
      } else {
        await tx.query("update fines set status = 'WAIVED', resolved_at = $2, note = coalesce($3, note) where id = $1",
          [id, now, note !== null && note.trim() !== '' ? note.trim() : null])
        await record(tx, actor, 'FINE_WAIVED', `waived a fine of ${amount} ${s.currency} for ${f.full_name}`, now, { type: 'MEMBER', id: f.member_id })
      }
      return fineById(tx, id)
    })
  }

  app.post('/api/fines/:id/pay', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    return c.json(await settle(db, idParam(c.req.param('id')), actor, 'PAID', null, now()))
  })

  app.post('/api/fines/:id/waive', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const body = await readJson(c)
    let note: string | null = null
    if (body !== null) {
      const v = new Check(body)
      note = v.str('note', { max: 500 })
      v.done()
    }
    return c.json(await settle(db, idParam(c.req.param('id')), actor, 'WAIVED', note, now()))
  })

  // ---- my account ----

  app.get('/api/me/summary', async (c) => {
    const user = signedIn(c)
    const { db, now } = deps(c)
    const at = now()
    const r = await one(db, `select
        (select count(*) from loans where member_id = $1 and status = 'ACTIVE') as active_loans,
        (select count(*) from loans where member_id = $1 and status = 'ACTIVE' and due_at < $2) as overdue_loans,
        (select count(*) from holds where member_id = $1 and status = 'READY') as holds_ready,
        (select count(*) from holds where member_id = $1 and status = 'WAITING') as holds_waiting,
        (select count(*) from loans where member_id = $1 and status = 'ACTIVE' and due_at >= $2 and due_at < $3) as due_soon`,
      [user.id, at, plusDays(at, 3)])
    return c.json({
      activeLoans: Number(r!.active_loans),
      overdueLoans: Number(r!.overdue_loans),
      holdsReady: Number(r!.holds_ready),
      holdsWaiting: Number(r!.holds_waiting),
      outstandingFines: fromCents(await unpaidTotal(db, user.id)),
      dueSoon: Number(r!.due_soon),
    })
  })

  app.get('/api/me/loans', async (c) => {
    const user = signedIn(c)
    const { db, now } = deps(c)
    const history = (c.req.query('status') ?? '').toUpperCase() === 'HISTORY'
    const rows = await db.query(history
      ? `${LOAN_SELECT} where l.member_id = $1 and l.status <> 'ACTIVE' order by l.checked_out_at desc, l.id desc`
      : `${LOAN_SELECT} where l.member_id = $1 and l.status = 'ACTIVE' order by l.due_at asc, l.id asc`, [user.id])
    const s = await loadSettings(db)
    return c.json(rows.map((r) => loanDto(r, s, now())))
  })

  app.get('/api/me/holds', async (c) => {
    const user = signedIn(c)
    const rows = await deps(c).db.query(
      `${HOLD_SELECT} where h.member_id = $1 and h.status in ('WAITING', 'READY') order by h.placed_at asc, h.id asc`, [user.id])
    return c.json(rows.map(holdDto))
  })

  app.get('/api/me/fines', async (c) => {
    const user = signedIn(c)
    const rows = await deps(c).db.query(`${FINE_SELECT} where f.member_id = $1 order by f.created_at desc, f.id desc`, [user.id])
    return c.json(rows.map(fineDto))
  })
}

