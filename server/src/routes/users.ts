import type { Hono } from 'hono'
import { createUser } from '../accounts'
import { ROLES, USER_STATUSES, isStaff, type Role, type User } from '../context'
import { count, one } from '../db'
import { ApiException, conflict, forbidden, notFound, notFoundMsg } from '../errors'
import type { AppEnv } from '../http'
import { admin, deps, readJson, staff } from '../http'
import { USER_SELECT, page, record, userById, userDto } from '../model'
import { Check, blankToNull, clamp, idParam, intParam } from '../validate'

const roleWord = (role: Role) => role.toLowerCase()

export function userRoutes(app: Hono<AppEnv>) {
  app.get('/api/users', async (c) => {
    staff(c)
    const { db, now } = deps(c)
    const q = c.req.query('q')
    const role = c.req.query('role')
    const status = c.req.query('status')
    if ((role && !ROLES.includes(role as Role)) || (status && !USER_STATUSES.includes(status as never))) {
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
    const filter = where.length ? ` where ${where.join(' and ')}` : ''
    const total = await count(db, `select count(*) as n from users u${filter}`, params)
    const rows = await db.query(`${USER_SELECT(`$${params.length + 1}`)}${filter} order by u.full_name, u.id limit ${size} offset ${pageNo * size}`,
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
      await t.query('update users set role = $2, status = $3, full_name = $4, phone = $5 where id = $1',
        [id, newRole, status, fullName!.trim(), blankToNull(phone)])
    })
    return c.json(await userById(db, id, now()))
  })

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
