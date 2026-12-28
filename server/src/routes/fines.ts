import type { Hono } from 'hono'
import { isStaff, type User } from '../context'
import type { Db, Row } from '../db'
import { count, one } from '../db'
import { ApiException, badRequest, conflict, forbidden, notFound } from '../errors'
import type { AppEnv } from '../http'
import { deps, readJson, signedIn, staff } from '../http'
import { FINE_SELECT, alertStaff, fineBalance, fineById, fineDto, fromCents, loadSettings, money, notify, page, record, toCents } from '../model'
import { localDate, startOfDay, addDays } from '../time'
import { Check, blankToNull, clamp, idParam, intParam } from '../validate'
import { newFine } from './circulation'
import { readRange } from './dashboard'

const FINE_REASONS = ['OVERDUE', 'LOST', 'DAMAGE', 'OTHER'] as const
const FINE_STATUSES = ['UNPAID', 'PAID', 'WAIVED'] as const
/** How a member paid at the desk. There is no card or online payment inside Shelfwise; staff record what they took. */
export const PAYMENT_METHODS = ['CASH', 'CARD', 'TRANSFER', 'OTHER'] as const

/** How the fines list can be ordered. */
const FINE_SORTS: Record<string, string> = {
  newest: 'f.created_at desc, f.id desc',
  oldest: 'f.created_at, f.id',
  largest: '(f.amount - f.paid_amount) desc, f.amount desc, f.id desc',
  member: 'lower(u.full_name), f.created_at desc, f.id desc',
}

export const PAYMENT_SELECT = `
  select p.*, u.full_name as member_name, u.card_number as member_card, f.reason as fine_reason, f.amount as fine_amount,
    b.title as book_title, r.full_name as received_by_name
  from fine_payments p
  join fines f on f.id = p.fine_id
  join users u on u.id = p.member_id
  left join users r on r.id = p.received_by
  left join loans l on l.id = f.loan_id
  left join copies c on c.id = l.copy_id
  left join books b on b.id = c.book_id`

export function paymentDto(r: Row) {
  return {
    id: Number(r.id),
    fineId: Number(r.fine_id),
    memberId: Number(r.member_id),
    memberName: r.member_name as string,
    memberCard: r.member_card as string,
    amount: fromCents(toCents(r.amount)),
    method: r.method as string,
    reference: (r.reference as string | null) ?? null,
    balanceAfter: fromCents(toCents(r.balance_after)),
    fineAmount: fromCents(toCents(r.fine_amount)),
    fineReason: r.fine_reason as string,
    bookTitle: (r.book_title as string | null) ?? null,
    receivedByName: (r.received_by_name as string | null) ?? null,
    paidAt: r.paid_at,
  }
}

async function paymentById(db: Db, id: number) {
  const r = await one(db, `${PAYMENT_SELECT} where p.id = $1`, [id])
  return r ? paymentDto(r) : null
}

/** A sum and how many rows made it up, as the fines overview shows them. */
function total(r: Row | null, n: string, amount: string) {
  return { count: Number(r?.[n] ?? 0), amount: fromCents(toCents(r?.[amount] ?? 0)) }
}

export function fineRoutes(app: Hono<AppEnv>) {
  /** The fines overview: what is owed now, and what was charged, collected and waived between two dates. */
  app.get('/api/fines/summary', async (c) => {
    staff(c)
    const { db, config, now } = deps(c)
    const zone = config.timeZone
    const { from, to } = readRange(c.req.query('from'), c.req.query('to'), localDate(now(), zone))
    const start = startOfDay(from, zone)
    const end = startOfDay(addDays(to, 1), zone)
    const owed = await one(db, `select
        count(*) filter (where status = 'UNPAID') as owed_n,
        coalesce(sum(amount - paid_amount) filter (where status = 'UNPAID'), 0) as owed,
        count(*) filter (where status = 'UNPAID' and paid_amount > 0) as part_paid,
        coalesce(sum(amount - paid_amount) filter (where status = 'UNPAID' and reason = 'OVERDUE'), 0) as owed_overdue,
        coalesce(sum(amount - paid_amount) filter (where status = 'UNPAID' and reason = 'LOST'), 0) as owed_lost,
        coalesce(sum(amount - paid_amount) filter (where status = 'UNPAID' and reason not in ('OVERDUE', 'LOST')), 0) as owed_other,
        count(*) filter (where created_at >= $1 and created_at < $2) as charged_n,
        coalesce(sum(amount) filter (where created_at >= $1 and created_at < $2), 0) as charged,
        count(*) filter (where status = 'PAID' and resolved_at >= $1 and resolved_at < $2) as paid_n,
        count(*) filter (where status = 'WAIVED' and resolved_at >= $1 and resolved_at < $2) as waived_n,
        coalesce(sum(amount - paid_amount) filter (where status = 'WAIVED' and resolved_at >= $1 and resolved_at < $2), 0) as waived,
        -- Fines paid before payments were recorded one by one count as one payment of the whole amount.
        count(*) filter (where status = 'PAID' and paid_amount = 0 and resolved_at >= $1 and resolved_at < $2) as legacy_n,
        coalesce(sum(amount) filter (where status = 'PAID' and paid_amount = 0 and resolved_at >= $1 and resolved_at < $2), 0) as legacy
      from fines`, [start, end])
    const took = await one(db, 'select count(*) as n, coalesce(sum(amount), 0) as total from fine_payments where paid_at >= $1 and paid_at < $2', [start, end])
    return c.json({
      from,
      to,
      outstanding: total(owed, 'owed_n', 'owed'),
      partlyPaid: Number(owed!.part_paid),
      outstandingOverdue: fromCents(toCents(owed!.owed_overdue)),
      outstandingLost: fromCents(toCents(owed!.owed_lost)),
      outstandingOther: fromCents(toCents(owed!.owed_other)),
      charged: total(owed, 'charged_n', 'charged'),
      collected: {
        count: Number(took!.n) + Number(owed!.legacy_n),
        amount: fromCents(toCents(took!.total) + toCents(owed!.legacy)),
      },
      paidInFull: Number(owed!.paid_n),
      waived: total(owed, 'waived_n', 'waived'),
    })
  })

  app.get('/api/fines', async (c) => {
    staff(c)
    const { db } = deps(c)
    const st = (c.req.query('status') ?? 'UNPAID').toUpperCase()
    const memberId = intParam(c.req.query('memberId'), null)
    const reason = (c.req.query('reason') ?? '').toUpperCase()
    const q = (c.req.query('q') ?? '').trim()
    const sortKey = c.req.query('sort') || 'newest'
    if (!Object.hasOwn(FINE_SORTS, sortKey)) throw badRequest('Sort by newest, oldest, largest or member.')
    if (reason !== '' && !(FINE_REASONS as readonly string[]).includes(reason)) throw badRequest('Choose overdue, lost, damage or other.')
    if (q.length > 100) throw badRequest('Search for at most 100 characters.')
    const pageNo = Math.max(intParam(c.req.query('page'), 0), 0)
    const size = clamp(intParam(c.req.query('size'), 20))
    const where: string[] = []
    const params: unknown[] = []
    if (st !== 'ALL') {
      params.push((FINE_STATUSES as readonly string[]).includes(st) ? st : 'UNPAID')
      where.push(`f.status = $${params.length}`)
    }
    if (memberId !== null) {
      params.push(memberId)
      where.push(`f.member_id = $${params.length}`)
    }
    if (reason !== '') {
      params.push(reason)
      where.push(`f.reason = $${params.length}`)
    }
    if (q !== '') {
      params.push(`%${q.toLowerCase().replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`)
      const n = params.length
      where.push(`(lower(u.full_name) like $${n} or lower(u.card_number) like $${n} or lower(coalesce(b.title, '')) like $${n} or lower(coalesce(f.note, '')) like $${n})`)
    }
    const filter = where.length ? ` where ${where.join(' and ')}` : ''
    const total = await count(db, `select count(*) as n from (${FINE_SELECT}${filter}) x`, params)
    const rows = await db.query(`${FINE_SELECT}${filter} order by ${FINE_SORTS[sortKey]} limit ${size} offset ${pageNo * size}`, params)
    return c.json(page(rows.map(fineDto), pageNo, size, total))
  })

  /** One fine with every payment taken against it, oldest first. */
  app.get('/api/fines/:id{[0-9]+}', async (c) => {
    staff(c)
    const { db } = deps(c)
    const id = idParam(c.req.param('id'))
    const fine = await fineById(db, id)
    if (!fine) throw notFound('Fine')
    const payments = await db.query(`${PAYMENT_SELECT} where p.fine_id = $1 order by p.paid_at, p.id`, [id])
    return c.json({ fine, payments: payments.map(paymentDto) })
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
      if (member.id === actor.id) throw forbidden('Another staff member has to add a charge to your own account.')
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

  /**
   * Takes a payment. With no amount it pays what is left; a smaller amount is a part payment, and more than is owed is
   * refused. The same request key twice returns the first payment instead of charging again, so a double tap or a retry
   * after a dropped connection is safe. The fine is locked while the payment is written, so two desks can't both take it.
   */
  app.post('/api/fines/:id/pay', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    const v = new Check((await readJson(c)) ?? {})
    const cents = v.money('amount', { min: 0.01, minMsg: 'Enter an amount above zero' })
    const method = v.oneOf('method', PAYMENT_METHODS) ?? 'CASH'
    const reference = blankToNull(v.str('reference', { max: 100 }))
    const key = blankToNull(v.str('requestKey', { max: 64 }))
    v.done()

    return c.json(await db.tx(async (tx) => {
      const f = await one(tx, 'select f.*, u.full_name, u.card_number from fines f join users u on u.id = f.member_id where f.id = $1 for update of f', [id])
      if (!f) throw notFound('Fine')
      if (key !== null) {
        const earlier = await one(tx, 'select id, fine_id from fine_payments where request_key = $1', [key])
        if (earlier) {
          if (Number(earlier.fine_id) !== id) throw conflict('This payment was already used for another fine.')
          return { fine: await fineById(tx, id), payment: await paymentById(tx, Number(earlier.id)) }
        }
      }
      if (f.status !== 'UNPAID') throw conflict('This fine is already settled.')
      const s = await loadSettings(tx)
      const owed = fineBalance(f)
      const paying = cents ?? owed
      if (paying > owed) {
        const msg = `Only ${money(owed)} ${s.currency} is still owed on this fine.`
        throw new ApiException(400, 'Please check the highlighted fields.', { amount: msg })
      }
      const left = owed - paying
      const at = now()
      const paid = await one(tx,
        `insert into fine_payments (fine_id, member_id, amount, method, reference, balance_after, received_by, request_key, paid_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
        [id, f.member_id, money(paying), method, reference, money(left), actor.id, key, at])
      await tx.query(
        `update fines set paid_amount = paid_amount + $2,
           status = case when $3 then 'PAID' else status end,
           resolved_at = case when $3 then $4 else resolved_at end,
           resolved_by = case when $3 then $5 else resolved_by end
         where id = $1`,
        [id, money(paying), left === 0, at, actor.id])
      const detail = left === 0
        ? `took a payment of ${money(paying)} ${s.currency} from ${f.full_name}`
        : `took a part payment of ${money(paying)} ${s.currency} from ${f.full_name}, ${money(left)} ${s.currency} still owed`
      await record(tx, actor, 'FINE_PAID', detail, at, { type: 'MEMBER', id: f.member_id })
      const receipt = `RCPT-${String(paid!.id).padStart(6, '0')}`
      await alertStaff(tx, 'STAFF_PAYMENT', `Payment taken: ${money(paying)} ${s.currency}`,
        `Receipt ${receipt} for card ${f.card_number}${left === 0 ? '. The fine is paid.' : `. ${money(left)} ${s.currency} is still owed.`}`,
        `/members/${f.member_id}`, `payment:${paid!.id}`, at, actor.id)
      return { fine: await fineById(tx, id), payment: await paymentById(tx, Number(paid!.id)) }
    }))
  })

  /** Waives what is still owed. Staff can't waive a fine on their own account; another staff member has to. */
  app.post('/api/fines/:id/waive', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    const body = await readJson(c)
    let note: string | null = null
    if (body !== null) {
      const v = new Check(body)
      note = blankToNull(v.str('note', { max: 500 }))
      v.done()
    }
    return c.json(await db.tx(async (tx) => {
      const f = await one(tx, 'select f.*, u.full_name, u.card_number from fines f join users u on u.id = f.member_id where f.id = $1 for update of f', [id])
      if (!f) throw notFound('Fine')
      if (f.status !== 'UNPAID') throw conflict('This fine is already settled.')
      if (Number(f.member_id) === actor.id) throw forbidden('Another staff member has to waive a fine on your own account.')
      const s = await loadSettings(tx)
      const at = now()
      const left = fineBalance(f)
      await tx.query("update fines set status = 'WAIVED', resolved_at = $2, resolved_by = $3, note = coalesce($4, note) where id = $1",
        [id, at, actor.id, note?.trim() ?? null])
      const part = toCents(f.paid_amount) > 0 ? ` (the rest of ${money(toCents(f.amount))} ${s.currency})` : ''
      await alertStaff(tx, 'STAFF_PAYMENT', `Fine waived: ${money(left)} ${s.currency}`,
        `${actor.full_name} waived a fine for card ${f.card_number}${note ? `: ${note}` : '.'}`, `/members/${f.member_id}`, `waived:${id}`, at, actor.id)
      await record(tx, actor, 'FINE_WAIVED', `waived ${money(left)} ${s.currency}${part} for ${f.full_name}${note ? `: ${note}` : ''}`, at,
        { type: 'MEMBER', id: f.member_id })
      return fineById(tx, id)
    }))
  })

  /** Payments taken, newest first, for the payments history and a member's profile. */
  app.get('/api/payments', async (c) => {
    staff(c)
    const { db } = deps(c)
    const memberId = intParam(c.req.query('memberId'), null)
    const pageNo = Math.max(intParam(c.req.query('page'), 0), 0)
    const size = clamp(intParam(c.req.query('size'), 20))
    const where: string[] = []
    const params: unknown[] = []
    if (memberId !== null) {
      params.push(memberId)
      where.push(`p.member_id = $${params.length}`)
    }
    const filter = where.length ? ` where ${where.join(' and ')}` : ''
    const total = await count(db, `select count(*) as n from fine_payments p${filter}`, params)
    const rows = await db.query(`${PAYMENT_SELECT}${filter} order by p.paid_at desc, p.id desc limit ${size} offset ${pageNo * size}`, params)
    return c.json(page(rows.map(paymentDto), pageNo, size, total))
  })

  /** One payment, for its receipt. Members may open receipts for their own payments. */
  app.get('/api/payments/:id{[0-9]+}', async (c) => {
    const user = signedIn(c)
    const payment = await paymentById(deps(c).db, idParam(c.req.param('id')))
    if (!payment || (!isStaff(user) && payment.memberId !== user.id)) throw notFound('Payment')
    return c.json(payment)
  })

  app.get('/api/me/payments', async (c) => {
    const user = signedIn(c)
    const rows = await deps(c).db.query(`${PAYMENT_SELECT} where p.member_id = $1 order by p.paid_at desc, p.id desc limit 100`, [user.id])
    return c.json(rows.map(paymentDto))
  })
}
