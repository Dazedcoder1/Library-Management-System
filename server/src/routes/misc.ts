import type { Hono } from 'hono'
import type { Row } from '../db'
import { count, one } from '../db'
import { badRequest, notFound } from '../errors'
import type { AppEnv } from '../http'
import { admin, deps, readJson, signedIn, staff } from '../http'
import { STAFF_ALERTS, alertStaff, fromCents, loadSettings, money, page, record, settingsDto, toCents } from '../model'
import { addDays, localDate, plusDays, startOfDay } from '../time'
import { Check, clamp, idParam, intParam } from '../validate'
import { activityDto } from './admin'
import { OPERATIONAL_ACTIONS } from './dashboard'

export function miscRoutes(app: Hono<AppEnv>) {
  // ---- notifications ----

  app.get('/api/notifications', async (c) => {
    const user = signedIn(c)
    const rows = await deps(c).db.query(
      'select * from notifications where user_id = $1 order by created_at desc, id desc limit 50', [user.id])
    return c.json(rows.map(notificationDto))
  })

  /** Every notification, newest first, a page at a time, optionally for one kind of alert or only unread ones. */
  app.get('/api/notifications/history', async (c) => {
    const user = signedIn(c)
    const { db } = deps(c)
    const params: unknown[] = [user.id]
    const filter = notificationFilter(c.req.query('category'), params)
    const unread = c.req.query('unread')
    if (unread !== undefined && unread !== '' && unread !== 'true' && unread !== 'false') throw badRequest('unread must be true or false.')
    const where = `user_id = $1${filter}${unread === 'true' ? ' and is_read = false' : ''}`
    const pageNo = Math.max(intParam(c.req.query('page'), 0), 0)
    const size = clamp(intParam(c.req.query('size'), 20))
    const total = await count(db, `select count(*) as n from notifications where ${where}`, params)
    const rows = await db.query(
      `select * from notifications where ${where} order by created_at desc, id desc limit ${size} offset ${pageNo * size}`, params)
    return c.json(page(rows.map(notificationDto), pageNo, size, total))
  })

  /** Unread notifications in all, and for each kind, for the tabs of the notification centre. */
  app.get('/api/notifications/counts', async (c) => {
    const user = signedIn(c)
    const rows = await deps(c).db.query<{ type: string; n: string }>(
      'select type, count(*) as n from notifications where user_id = $1 and is_read = false group by type', [user.id])
    const byType: Record<string, number> = {}
    let unread = 0
    for (const r of rows) {
      byType[r.type] = Number(r.n)
      unread += Number(r.n)
    }
    return c.json({ unread, byType })
  })

  app.get('/api/notifications/unread-count', async (c) => {
    const user = signedIn(c)
    return c.json({ count: await count(deps(c).db, 'select count(*) as n from notifications where user_id = $1 and is_read = false', [user.id]) })
  })

  app.post('/api/notifications/:id/read', async (c) => {
    const user = signedIn(c)
    const { db } = deps(c)
    const id = idParam(c.req.param('id'))
    const n = await one<{ user_id: number }>(db, 'select user_id from notifications where id = $1', [id])
    if (!n || n.user_id !== user.id) throw notFound('Notification')
    await db.query('update notifications set is_read = true where id = $1', [id])
    return c.body(null, 204)
  })

  /** Marks everything read, or only one kind when `category` is given. */
  app.post('/api/notifications/read-all', async (c) => {
    const user = signedIn(c)
    const params: unknown[] = [user.id]
    const filter = notificationFilter(c.req.query('category'), params)
    await deps(c).db.query(`update notifications set is_read = true where user_id = $1 and is_read = false${filter}`, params)
    return c.body(null, 204)
  })

  /** An admin's message to every librarian and admin, shown in their notification centre. */
  app.post('/api/staff/announcements', async (c) => {
    const actor = admin(c)
    const { db, now } = deps(c)
    const v = new Check(await readJson(c))
    const title = v.str('title', { required: 'Give the announcement a title', max: 160, maxMsg: 'Keep the title under 160 characters' })
    const message = v.str('message', { required: 'Write the announcement', max: 500, maxMsg: 'Keep the announcement under 500 characters' })
    v.done()
    const at = now()
    const sent = await db.tx(async (tx) => {
      const key = `announce:${actor.id}:${at.getTime()}`
      await alertStaff(tx, 'STAFF_ANNOUNCE', title!.trim(), message!.trim(), null, key, at)
      await record(tx, actor, 'ANNOUNCEMENT', `sent staff the announcement "${title!.trim()}"`, at)
      return count(tx, 'select count(*) as n from notifications where dedupe_key = $1', [key])
    })
    return c.json({ sent }, 201)
  })

  // ---- dashboard ----

  app.get('/api/dashboard', async (c) => {
    staff(c)
    const { db, config, now } = deps(c)
    const zone = config.timeZone
    const at = now()
    const today = localDate(at, zone)
    const endOfToday = startOfDay(addDays(today, 1), zone)
    const t = (await one(db, `select
        (select count(*) from books) as titles,
        (select count(*) from copies where status not in ('LOST', 'WITHDRAWN')) as copies,
        (select count(*) from copies where status = 'AVAILABLE') as available,
        (select count(*) from users where role = 'MEMBER') as members,
        (select count(*) from loans where status = 'ACTIVE') as active,
        (select count(distinct c.book_id) from loans l join copies c on c.id = l.copy_id where l.status = 'ACTIVE') as titles_out,
        (select count(*) from loans where status = 'ACTIVE' and due_at < $1) as overdue,
        (select count(*) from loans where status = 'ACTIVE' and due_at between $1 and $2) as due_today,
        (select count(*) from holds where status = 'WAITING') as waiting,
        (select count(*) from holds where status = 'READY') as ready,
        (select coalesce(sum(amount - paid_amount), 0) from fines where status = 'UNPAID') as fines`, [at, endOfToday]))!
    const n = (k: string) => Number(t[k])

    const first = addDays(today, -29)
    const since = startOfDay(first, zone)
    const days = new Map<string, [number, number]>()
    for (let d = first; d <= today; d = addDays(d, 1)) days.set(d, [0, 0])
    for (const l of await db.query('select checked_out_at from loans where checked_out_at > $1', [since])) {
      const c1 = days.get(localDate(new Date(l.checked_out_at), zone))
      if (c1) c1[0]++
    }
    for (const l of await db.query("select returned_at from loans where returned_at > $1 and status = 'RETURNED'", [since])) {
      const c2 = days.get(localDate(new Date(l.returned_at), zone))
      if (c2) c2[1]++
    }
    const popular = await db.query(
      `select b.id, b.title, b.authors, b.cover_url, count(*) as loans from loans l join copies c on c.id = l.copy_id
       join books b on b.id = c.book_id where l.checked_out_at >= $1
       group by b.id, b.title, b.authors, b.cover_url order by count(*) desc, b.id limit 5`, [plusDays(at, -90)])
    const genres = await db.query(
      'select genre, count(*) as n from books where genre is not null group by genre order by count(*) desc, genre')
    const recent = await db.query(
      'select * from activities where action = any($1::text[]) order by created_at desc, id desc limit 15', [OPERATIONAL_ACTIONS])
    return c.json({
      totals: {
        titles: n('titles'), copies: n('copies'), availableCopies: n('available'), members: n('members'),
        activeLoans: n('active'), titlesOnLoan: n('titles_out'), overdueLoans: n('overdue'), dueToday: n('due_today'), holdsWaiting: n('waiting'),
        holdsReady: n('ready'), outstandingFines: fromCents(toCents(t.fines)),
      },
      loansByDay: [...days].map(([date, [checkouts, returns]]) => ({ date, checkouts, returns })),
      popularBooks: popular.map((p) => ({ bookId: p.id, title: p.title, authors: p.authors, coverUrl: p.cover_url, loans: Number(p.loans) })),
      genreBreakdown: genres.map((g) => ({ genre: g.genre, count: Number(g.n) })),
      recentActivity: recent.map(activityDto),
    })
  })

  // ---- settings ----

  app.get('/api/settings', async (c) => c.json(settingsDto(await loadSettings(deps(c).db))))

  app.put('/api/settings', async (c) => {
    const actor = admin(c)
    const { db, now } = deps(c)
    const v = new Check(await readJson(c))
    const libraryName = v.str('libraryName', { required: "Enter the library's name", max: 120 })
    const currency = v.str('currency', { required: 'must not be blank', pattern: /^[A-Z]{3}$/, patternMsg: 'Use a 3-letter currency code, like INR' })
    const day = { required: 'must not be null', min: 1, minMsg: 'At least 1 day' }
    const loanDays = v.int('loanDays', { ...day, max: 365 })
    const renewalDays = v.int('renewalDays', { ...day, max: 365 })
    const maxRenewals = v.int('maxRenewals', { required: 'must not be null', min: 0, minMsg: "Can't be negative", max: 20 })
    const maxActiveLoans = v.int('maxActiveLoans', { required: 'must not be null', min: 1, minMsg: 'At least 1', max: 100 })
    const amount = { required: 'must not be null', min: 0, minMsg: "Can't be negative" }
    const finePerDay = v.money('finePerDay', amount)
    const maxFinePerLoan = v.money('maxFinePerLoan', amount)
    const lostItemFee = v.money('lostItemFee', amount)
    const holdPickupDays = v.int('holdPickupDays', { ...day, max: 60 })
    const fineBlockThreshold = v.money('fineBlockThreshold', amount)
    const announcement = v.str('announcement', { max: 500, maxMsg: 'Keep the announcement under 500 characters' })
    const allowRegistration = v.bool('allowRegistration')
    const readerEnabled = v.bool('readerEnabled')
    v.done()
    const note = (announcement ?? '').trim()
    const saved = await db.tx(async (tx) => {
      await tx.query(
        `update library_settings set library_name = $1, currency = $2, loan_days = $3, renewal_days = $4, max_renewals = $5,
           max_active_loans = $6, fine_per_day = $7, max_fine_per_loan = $8, lost_item_fee = $9, hold_pickup_days = $10,
           fine_block_threshold = $11, announcement = $12, allow_registration = coalesce($13, allow_registration),
           reader_enabled = coalesce($14, reader_enabled)
         where id = 1`,
        [libraryName!.trim(), currency, loanDays, renewalDays, maxRenewals, maxActiveLoans, money(finePerDay!), money(maxFinePerLoan!),
          money(lostItemFee!), holdPickupDays, money(fineBlockThreshold!), note === '' ? null : note, allowRegistration, readerEnabled])
      await record(tx, actor, 'SETTINGS', 'updated the library settings', now())
      return loadSettings(tx)
    })
    return c.json(settingsDto(saved))
  })
}

function notificationDto(n: Row) {
  return { id: n.id, type: n.type, title: n.title, message: n.message, link: n.link, read: n.is_read, createdAt: n.created_at }
}

/** `personal` is everything that isn't a staff alert; a staff alert kind narrows to that kind. */
function notificationFilter(category: string | undefined, params: unknown[]): string {
  if (category === undefined || category === '') return ''
  if (category === 'personal') {
    params.push([...STAFF_ALERTS])
    return ` and not (type = any($${params.length}::text[]))`
  }
  if (!(STAFF_ALERTS as readonly string[]).includes(category)) throw badRequest('There is no such kind of notification.')
  params.push(category)
  return ` and type = $${params.length}`
}
