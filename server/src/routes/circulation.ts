import type { Hono } from 'hono'
import { isStaff, type User } from '../context'
import type { Db } from '../db'
import { count, one } from '../db'
import { badRequest, conflict, forbidden, notFound, notFoundMsg } from '../errors'
import type { AppEnv } from '../http'
import { deps, readJson, signedIn, staff } from '../http'
import {
  FINE_SELECT, HOLD_SELECT, LOAN_SELECT, checkCanBorrow, daysOverdue, fineById, fineDto, holdById, holdDto, loadSettings,
  loanById, loanDto, money, notify, overdueFine, page, readyIfFree, record, releaseCopy, unpaidTotal, fromCents, type Settings,
} from '../model'
import { plusDays } from '../time'
import { Check, blankToNull, clamp, idParam, intParam } from '../validate'

const FINE_REASONS = ['OVERDUE', 'LOST', 'DAMAGE', 'OTHER'] as const
const days = (n: number) => `${n}${n === 1 ? ' day' : ' days'}`

async function lockUser(db: Db, id: number) {
  return one<User>(db, 'select * from users where id = $1 for update', [id])
}

/** Lends a copy to a member, following the same rules as the desk always has. Returns the new loan's id. */
async function lend(db: Db, member: User, copyId: number, actor: User, s: Settings, now: Date): Promise<number> {
  await checkCanBorrow(db, member, s)
  const active = await count(db, "select count(*) as n from loans where member_id = $1 and status = 'ACTIVE'", [member.id])
  if (active >= s.maxActiveLoans) throw conflict(`${member.full_name} already has ${active} books out, the most allowed.`)
  const copy = (await one(db, 'select c.*, b.title from copies c join books b on b.id = c.book_id where c.id = $1 for update', [copyId]))!
  const memberHold = await one(db,
    "select * from holds where book_id = $1 and member_id = $2 and status in ('WAITING', 'READY') order by id limit 1 for update",
    [copy.book_id, member.id])
  switch (copy.status) {
    case 'AVAILABLE':
      break
    case 'ON_HOLD_SHELF': {
      const reserved = await one(db,
        "select h.member_id, u.full_name from holds h join users u on u.id = h.member_id where h.copy_id = $1 and h.status = 'READY' limit 1",
        [copy.id])
      if (reserved && reserved.member_id !== member.id) throw conflict(`This copy is on the hold shelf for ${reserved.full_name}.`)
      break
    }
    case 'ON_LOAN':
      throw conflict('This copy is already on loan. Return it first.')
    default:
      throw conflict(`This copy is marked ${String(copy.status).toLowerCase().replace(/_/g, ' ')} and can't be lent.`)
  }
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
    `insert into loans (copy_id, member_id, checked_out_at, due_at, status, renewals)
     values ($1, $2, $3, $4, 'ACTIVE', 0) returning id`,
    [copy.id, member.id, now, plusDays(now, s.loanDays)])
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

async function doReturn(db: Db, loanId: number, actor: User, s: Settings, now: Date) {
  const loan = await one(db,
    `select l.*, c.book_id, b.title, u.full_name from loans l join copies c on c.id = l.copy_id join books b on b.id = c.book_id
     join users u on u.id = l.member_id where l.id = $1 for update of l`, [loanId])
  if (!loan) throw notFound('Loan')
  if (loan.status !== 'ACTIVE') throw conflict('This loan has already ended.')
  await db.query("update loans set returned_at = $2, status = 'RETURNED' where id = $1", [loanId, now])
  let fineId: number | null = null
  const amount = overdueFine(s, loan.due_at, now)
  if (amount > 0) {
    const late = daysOverdue(loan.due_at, now)
    fineId = await newFine(db, loan.member_id, loanId, amount, 'OVERDUE', `${days(late)} late`, now)
    await notify(db, loan.member_id, 'FINE', `Late fee for ${loan.title}`,
      `A fine of ${money(amount)} ${s.currency} was added because the book came back ${days(late)} late.`, '/account', now)
  }
  const ready = await releaseCopy(db, loan.copy_id, s, now)
  await record(db, actor, 'RETURN', `checked in ${loan.title} from ${loan.full_name}`, now, { type: 'BOOK', id: loan.book_id })
  let holdReadyFor = null
  if (ready) {
    const m = await one<{ full_name: string }>(db, 'select full_name from users where id = $1', [ready.member_id])
    holdReadyFor = { holdId: ready.id, memberName: m?.full_name ?? '' }
  }
  return {
    loan: await loanById(db, loanId, s, now),
    fine: fineId === null ? null : await fineById(db, fineId),
    holdReadyFor,
  }
}

export function circulationRoutes(app: Hono<AppEnv>) {
  // ---- loans ----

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
    if (q && q.trim() !== '') {
      const p = add(`%${q.trim().toLowerCase()}%`)
      where.push(`(lower(b.title) like ${p} or lower(u.full_name) like ${p} or lower(c.barcode) like ${p} or lower(u.card_number) like ${p})`)
    }
    const filter = where.length ? ` where ${where.join(' and ')}` : ''
    const order = st === 'ACTIVE' || st === 'OVERDUE' || !['ALL', 'RETURNED', 'LOST'].includes(st)
      ? 'l.due_at asc, l.id asc' : 'l.checked_out_at desc, l.id desc'
    const total = await count(db,
      `select count(*) as n from loans l join copies c on c.id = l.copy_id join books b on b.id = c.book_id join users u on u.id = l.member_id${filter}`,
      params)
    const rows = await db.query(`${LOAN_SELECT}${filter} order by ${order} limit ${size} offset ${pageNo * size}`, params)
    const s = await loadSettings(db)
    return c.json(page(rows.map((r) => loanDto(r, s, at)), pageNo, size, total))
  })

  app.post('/api/loans/checkout', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const v = new Check(await readJson(c))
    const memberId = v.int('memberId')
    const card = v.str('cardNumber', { max: 20 })
    const barcode = v.str('barcode', { required: 'Scan or type a barcode', max: 30 })
    v.done()
    const loan = await db.tx(async (tx) => {
      let member: User | null
      if (memberId !== null) {
        member = await lockUser(tx, memberId)
        if (!member) throw notFound('Member')
      } else if (card !== null && card.trim() !== '') {
        const found = await one<{ id: number }>(tx, 'select id from users where lower(card_number) = $1', [card.trim().toLowerCase()])
        if (!found) throw notFoundMsg('No member has this card number.')
        member = (await lockUser(tx, found.id))!
      } else {
        throw badRequest('Choose a member or scan their library card.')
      }
      const copy = await one<{ id: number }>(tx, 'select id from copies where lower(barcode) = $1', [barcode!.trim().toLowerCase()])
      if (!copy) throw notFoundMsg('No copy has this barcode.')
      const s = await loadSettings(tx)
      const id = await lend(tx, member, copy.id, actor, s, now())
      return loanById(tx, id, s, now())
    })
    return c.json(loan, 201)
  })

  app.post('/api/loans/:id/renew', async (c) => {
    const actor = signedIn(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    const loan = await db.tx(async (tx) => {
      const l = await one(tx,
        `select l.*, c.book_id, b.title from loans l join copies c on c.id = l.copy_id join books b on b.id = c.book_id
         where l.id = $1 for update of l`, [id])
      if (!l) throw notFound('Loan')
      const own = l.member_id === actor.id
      if (!isStaff(actor) && !own) throw notFound('Loan')
      const s = await loadSettings(tx)
      const at = now()
      if (l.status !== 'ACTIVE') throw conflict('This loan has already ended.')
      if (at.getTime() > l.due_at.getTime()) throw conflict("Overdue books can't be renewed. Please return it.")
      if (l.renewals >= s.maxRenewals) throw conflict(`This book has been renewed the most times allowed (${s.maxRenewals}).`)
      if ((await count(tx, "select count(*) as n from holds where book_id = $1 and status = 'WAITING'", [l.book_id])) > 0) {
        throw conflict("Someone is waiting for this book, so it can't be renewed.")
      }
      const member = (await one<User>(tx, 'select * from users where id = $1', [l.member_id]))!
      await checkCanBorrow(tx, member, s)
      await tx.query('update loans set due_at = $2, renewals = renewals + 1, due_soon_notified = false where id = $1',
        [id, plusDays(l.due_at, s.renewalDays)])
      await record(tx, actor, 'RENEW', own ? `renewed ${l.title}` : `renewed ${l.title} for ${member.full_name}`, at, { type: 'BOOK', id: l.book_id })
      return loanById(tx, id, s, at)
    })
    return c.json(loan)
  })

  app.post('/api/loans/:id/return', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    return c.json(await db.tx(async (tx) => doReturn(tx, id, actor, await loadSettings(tx), now())))
  })

  app.post('/api/loans/return', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const v = new Check(await readJson(c))
    const barcode = v.str('barcode', { required: 'Scan or type a barcode', max: 30 })
    v.done()
    return c.json(await db.tx(async (tx) => {
      const copy = await one<{ id: number }>(tx, 'select id from copies where lower(barcode) = $1', [barcode!.trim().toLowerCase()])
      if (!copy) throw notFoundMsg('No copy has this barcode.')
      const loan = await one<{ id: number }>(tx, "select id from loans where copy_id = $1 and status = 'ACTIVE' order by id limit 1", [copy.id])
      if (!loan) throw conflict("This copy isn't on loan.")
      return doReturn(tx, loan.id, actor, await loadSettings(tx), now())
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
      await tx.query("update loans set status = 'LOST', returned_at = $2 where id = $1", [id, at])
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

  app.get('/api/holds', async (c) => {
    staff(c)
    const { db } = deps(c)
    const status = (c.req.query('status') ?? '').toUpperCase()
    const memberId = intParam(c.req.query('memberId'), null)
    const pageNo = Math.max(intParam(c.req.query('page'), 0), 0)
    const size = clamp(intParam(c.req.query('size'), 20))
    const statuses = status === 'WAITING' || status === 'READY' || status === 'FULFILLED' || status === 'CANCELLED' || status === 'EXPIRED'
      ? [status]
      : status === 'ALL' ? ['WAITING', 'READY', 'FULFILLED', 'CANCELLED', 'EXPIRED'] : ['WAITING', 'READY']
    const params: unknown[] = [statuses]
    let filter = ' where h.status = any($1::text[])'
    if (memberId !== null) {
      params.push(memberId)
      filter += ' and h.member_id = $2'
    }
    const total = await count(db, `select count(*) as n from holds h${filter}`, params)
    const rows = await db.query(`${HOLD_SELECT}${filter} order by h.status asc, h.placed_at asc, h.id asc limit ${size} offset ${pageNo * size}`, params)
    return c.json(page(rows.map(holdDto), pageNo, size, total))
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
      await record(tx, actor, 'HOLD_PLACED', self ? `placed a hold on ${book.title}` : `placed a hold on ${book.title} for ${member.full_name}`, at, { type: 'BOOK', id: book.id })
      return holdById(tx, h!.id)
    })
    return c.json(hold, 201)
  })

  app.delete('/api/holds/:id', async (c) => {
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
      await record(tx, actor, 'HOLD_CANCELLED', h.member_id === actor.id
        ? `cancelled a hold on ${h.title}`
        : `cancelled ${h.full_name}'s hold on ${h.title}`, now(), { type: 'BOOK', id: h.book_id })
    })
    return c.body(null, 204)
  })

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

