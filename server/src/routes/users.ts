import type { Hono } from 'hono'
import { createUser } from '../accounts'
import { ROLES, USER_STATUSES, isStaff, type Role, type User, type UserStatus } from '../context'
import { count, one } from '../db'
import { ApiException, conflict, forbidden, notFound, notFoundMsg } from '../errors'
import type { AppEnv, Ctx } from '../http'
import { admin, deps, readJson, staff } from '../http'
import { USER_SELECT, borrowProblem, fromCents, loadSettings, page, record, unpaidTotal, userById, userDto } from '../model'
import { activityDto } from './admin'
import { Check, blankToNull, clamp, idParam, intParam } from '../validate'

const roleWord = (role: Role) => role.toLowerCase()

/** How the member directory can be ordered. Counts sort by the columns the list already works out. */
const MEMBER_SORTS: Record<string, string> = {
  name: 'lower(u.full_name), u.id',
  newest: 'u.created_at desc, u.id desc',
  oldest: 'u.created_at, u.id',
  loans: 'active_loans desc, lower(u.full_name), u.id',
  overdue: 'overdue_loans desc, lower(u.full_name), u.id',
  fines: 'outstanding desc, lower(u.full_name), u.id',
}
/** Members with something open: books out, overdue books or unpaid fines. */
const STANDINGS = ['loans', 'overdue', 'fines']

/** Suspends or reactivates an account, with the same limits as the edit form, and records why. */
async function changeStatus(c: Ctx, status: UserStatus) {
  const actor = staff(c)
  const id = idParam(c.req.param('id'))
  const v = new Check((await readJson(c)) ?? {})
  const reason = v.str('reason', { max: 200, maxMsg: 'Keep the reason under 200 characters' })
  v.done()
  const { db, now } = deps(c)
  await db.tx(async (t) => {
    const u = await one<User>(t, 'select * from users where id = $1 for update', [id])
    if (!u) throw notFound('Member')
    if (u.id === actor.id) throw conflict("You can't suspend or reactivate your own account.")
    if (isStaff(u) && actor.role !== 'ADMIN') throw forbidden('Only an admin can suspend or reactivate staff accounts.')
    if (u.status === status) throw conflict(status === 'SUSPENDED' ? 'This account is already suspended.' : 'This account is already active.')
    await t.query('update users set status = $2 where id = $1', [id, status])
    const what = `${status === 'SUSPENDED' ? 'suspended' : 'reactivated'} ${u.full_name}${reason ? `: ${reason.trim()}` : ''}`
    await record(t, actor, status === 'SUSPENDED' ? 'MEMBER_SUSPENDED' : 'MEMBER_REACTIVATED', what, now(), { type: 'MEMBER', id })
  })
  return c.json(await userById(db, id, now()))
}

export function userRoutes(app: Hono<AppEnv>) {
  app.get('/api/users', async (c) => {
    staff(c)
    const { db, now } = deps(c)
    const q = c.req.query('q')
    const role = c.req.query('role')
    const status = c.req.query('status')
    const standing = c.req.query('standing')
    const sort = c.req.query('sort') || 'name'
    if (
      (role && !ROLES.includes(role as Role)) ||
      (status && !USER_STATUSES.includes(status as never)) ||
      (standing && !STANDINGS.includes(standing)) ||
      !Object.hasOwn(MEMBER_SORTS, sort)
    ) {
      throw new ApiException(400, "The request couldn't be read. Please check the values and try again.")
    }
    const pageNo = Math.max(intParam(c.req.query('page'), 0), 0)
    const size = clamp(intParam(c.req.query('size'), 20))
    const where: string[] = []
    const params: unknown[] = []
    if (q && q.trim() !== '') {
      params.push(`%${q.trim().toLowerCase()}%`)
      const p = `$${params.length}`
      where.push(`(lower(u.full_name) like ${p} or lower(u.email) like ${p} or lower(u.card_number) like ${p})`)
    }
    if (role) {
      params.push(role)
      where.push(`u.role = $${params.length}`)
    }
    if (status) {
      params.push(status)
      where.push(`u.status = $${params.length}`)
    }
    if (standing === 'overdue') {
      params.push(now())
      where.push(`exists (select 1 from loans l where l.member_id = u.id and l.status = 'ACTIVE' and l.due_at < $${params.length})`)
    } else if (standing === 'fines') {
      where.push("exists (select 1 from fines f where f.member_id = u.id and f.status = 'UNPAID')")
    } else if (standing === 'loans') {
      where.push("exists (select 1 from loans l where l.member_id = u.id and l.status = 'ACTIVE')")
    }
    const filter = where.length ? ` where ${where.join(' and ')}` : ''
    const total = await count(db, `select count(*) as n from users u${filter}`, params)
    const rows = await db.query(`${USER_SELECT(`$${params.length + 1}`)}${filter} order by ${MEMBER_SORTS[sort]} limit ${size} offset ${pageNo * size}`,
      [...params, now()])
    return c.json(page(rows.map(userDto), pageNo, size, total))
  })

  app.get('/api/users/by-card/:card', async (c) => {
    staff(c)
    const { db, now } = deps(c)
    const r = await one(db, `${USER_SELECT('$2')} where lower(u.card_number) = $1`, [c.req.param('card').trim().toLowerCase(), now()])
    if (!r) throw notFoundMsg('No member has this card number.')
    return c.json(userDto(r))
  })

  app.get('/api/users/:id', async (c) => {
    staff(c)
    const u = await userById(deps(c).db, idParam(c.req.param('id')), deps(c).now())
    if (!u) throw notFound('Member')
    return c.json(u)
  })

  app.post('/api/users', async (c) => {
    const actor = staff(c)
    const v = new Check(await readJson(c))
    const fullName = v.str('fullName', { required: 'Enter a name', max: 120 })
    const email = v.str('email', { required: 'Enter an email', email: 'Enter a valid email', max: 255 })
    const phone = v.str('phone', { max: 30 })
    const password = v.str('password', { required: 'Set a password', min: 8, max: 100, minMsg: 'Use at least 8 characters', maxMsg: 'Use at least 8 characters' })
    const role = v.oneOf('role', ROLES) ?? 'MEMBER'
    v.done()
    if (role !== 'MEMBER' && actor.role !== 'ADMIN') throw forbidden('Only an admin can create staff accounts.')
    const { db, now } = deps(c)
    const user = await db.tx(async (t) => {
      const u = await createUser(t, fullName!, email!, phone, password!, role, now())
      await record(t, actor, 'MEMBER_CREATED', `added ${roleWord(role)} ${u.full_name}`, now(), { type: 'MEMBER', id: u.id })
      return u
    })
    return c.json(await userById(db, user.id, now()), 201)
  })

  app.put('/api/users/:id', async (c) => {
    const actor = staff(c)
    const id = idParam(c.req.param('id'))
    const v = new Check(await readJson(c))
    const fullName = v.str('fullName', { required: 'Enter a name', max: 120 })
    const phone = v.str('phone', { max: 30 })
    const status = v.oneOf('status', USER_STATUSES, 'Choose a status')
    const role = v.oneOf('role', ROLES)
    v.done()
    const { db, now } = deps(c)
    await db.tx(async (t) => {
      const u = await one<User>(t, 'select * from users where id = $1 for update', [id])
      if (!u) throw notFound('Member')
      let newRole = u.role
      if (role !== null && role !== u.role) {
        if (actor.role !== 'ADMIN') throw forbidden('Only an admin can change roles.')
        if (u.id === actor.id) throw conflict("You can't change your own role.")
        if (u.role === 'ADMIN' && (await count(t, "select count(*) as n from users where role = 'ADMIN'")) <= 1) {
          throw conflict('The library needs at least one admin.')
        }
        newRole = role
      }
      if (isStaff({ ...u, role: newRole }) && actor.role !== 'ADMIN' && u.id !== actor.id) {
        throw forbidden('Only an admin can edit staff accounts.')
      }
      if (status !== u.status) {
        if (u.id === actor.id) throw conflict("You can't suspend your own account.")
        await record(t, actor, status === 'SUSPENDED' ? 'MEMBER_SUSPENDED' : 'MEMBER_REACTIVATED',
          `${status === 'SUSPENDED' ? 'suspended ' : 'reactivated '}${fullName!.trim()}`, now(), { type: 'MEMBER', id })
      }
      const changed = [
        fullName!.trim() !== u.full_name ? 'name' : null,
        (blankToNull(phone) ?? null) !== (u.phone ?? null) ? 'phone number' : null,
      ].filter((x): x is string => x !== null)
      if (changed.length) {
        await record(t, actor, 'MEMBER_UPDATED', `changed the ${changed.join(' and ')} of ${fullName!.trim()}`, now(), { type: 'MEMBER', id })
      }
      if (newRole !== u.role) {
        const as = newRole === 'ADMIN' ? 'an admin' : `a ${roleWord(newRole)}`
        await record(t, actor, 'MEMBER_ROLE', `made ${fullName!.trim()} ${as}`, now(), { type: 'MEMBER', id })
      }
      await t.query('update users set role = $2, status = $3, full_name = $4, phone = $5 where id = $1',
        [id, newRole, status, fullName!.trim(), blankToNull(phone)])
    })
    return c.json(await userById(db, id, now()))
  })

  /**
   * Whether the member can borrow right now under the library's rules, with every reason they can't. The same rules
   * the desk applies at checkout, so this changes nothing and decides nothing on its own.
   */
  app.get('/api/users/:id{[0-9]+}/eligibility', async (c) => {
    staff(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    const u = await one<User>(db, 'select * from users where id = $1', [id])
    if (!u) throw notFound('Member')
    const s = await loadSettings(db)
    const at = now()
    const active = await count(db, "select count(*) as n from loans where member_id = $1 and status = 'ACTIVE'", [id])
    const overdue = await count(db, "select count(*) as n from loans where member_id = $1 and status = 'ACTIVE' and due_at < $2", [id, at])
    const unpaid = await unpaidTotal(db, id)
    const problems: string[] = []
    const block = await borrowProblem(db, u, s)
    if (block) problems.push(block)
    if (active >= s.maxActiveLoans) problems.push(`${u.full_name} already has ${active} books out, the most allowed.`)
    return c.json({
      canBorrow: problems.length === 0,
      problems,
      activeLoans: active,
      maxActiveLoans: s.maxActiveLoans,
      loansLeft: Math.max(0, s.maxActiveLoans - active),
      overdueLoans: overdue,
      outstandingFines: fromCents(unpaid),
      fineBlockThreshold: s.fineBlockThreshold > 0 ? fromCents(s.fineBlockThreshold) : null,
      loanDays: s.loanDays,
      maxRenewals: s.maxRenewals,
    })
  })

  /** What happened to this account and what the member did, newest first: the audit trail entries about them. */
  app.get('/api/users/:id{[0-9]+}/activity', async (c) => {
    staff(c)
    const { db } = deps(c)
    const id = idParam(c.req.param('id'))
    if (!(await one(db, 'select id from users where id = $1', [id]))) throw notFound('Member')
    const limit = Math.min(Math.max(intParam(c.req.query('limit'), 50), 1), 100)
    const rows = await db.query(
      `select * from activities where (entity_type = 'MEMBER' and entity_id = $1) or actor_id = $1
       order by created_at desc, id desc limit $2`,
      [id, limit],
    )
    return c.json(rows.map(activityDto))
  })

  app.post('/api/users/:id{[0-9]+}/suspend', (c) => changeStatus(c, 'SUSPENDED'))
  app.post('/api/users/:id{[0-9]+}/reactivate', (c) => changeStatus(c, 'ACTIVE'))

  app.delete('/api/users/:id', async (c) => {
    const actor = admin(c)
    const id = idParam(c.req.param('id'))
    const { db, now } = deps(c)
    await db.tx(async (t) => {
      const u = await one<User>(t, 'select * from users where id = $1', [id])
      if (!u) throw notFound('Member')
      if (u.id === actor.id) throw conflict("You can't delete your own account.")
      if ((await count(t, "select count(*) as n from loans where member_id = $1 and status = 'ACTIVE'", [id])) > 0) {
        throw conflict('This member still has books on loan.')
      }
      if ((await count(t, "select count(*) as n from fines where member_id = $1 and status = 'UNPAID'", [id])) > 0) {
        throw conflict('This member has unpaid fines.')
      }
      if ((await count(t, 'select (select count(*) from loans where member_id = $1) + (select count(*) from fines where member_id = $1) as n', [id])) > 0) {
        // Keep lending history intact: suspend instead of deleting rows that other records point to.
        throw conflict('This member has lending history. Suspend the account instead.')
      }
      await t.query('delete from users where id = $1', [id])
      await record(t, actor, 'MEMBER_DELETED', `deleted the account of ${u.full_name}`, now())
    })
    return c.body(null, 204)
  })
}
