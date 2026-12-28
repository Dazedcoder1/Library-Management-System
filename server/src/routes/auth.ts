import type { Hono } from 'hono'
import { authResponse, createUser, hashPassword, passwordMatches } from '../accounts'
import type { User } from '../context'
import { count, one } from '../db'
import { ApiException, badRequest, conflict, forbidden } from '../errors'
import type { AppEnv } from '../http'
import { deps, readJson, signedIn } from '../http'
import { loadSettings, record, userById } from '../model'
import { checkLimit, clearAttempts, clientAddress, noteAttempt } from '../limits'
import { prepare } from '../startup'
import { Check, blankToNull } from '../validate'

const PASSWORD = { required: 'Choose a password', min: 8, max: 100, minMsg: 'Use at least 8 characters', maxMsg: 'Use at least 8 characters' }

export function authRoutes(app: Hono<AppEnv>) {
  app.post('/api/auth/register', async (c) => {
    const { db, config, now } = deps(c)
    const v = new Check(await readJson(c))
    const fullName = v.str('fullName', { required: 'Enter your name', max: 120 })
    const email = v.str('email', { required: 'Enter your email', email: 'Enter a valid email', max: 255 })
    const password = v.str('password', PASSWORD)
    const phone = v.str('phone', { max: 30 })
    v.done()
    const address = clientAddress(c)
    await checkLimit(db, 'register', address, now())
    const { secret } = await prepare(deps(c))
    const user = await db.tx(async (t) => {
      if (!(await loadSettings(t)).allowRegistration) {
        throw forbidden('New sign-ups are closed. Ask the library for an account.')
      }
      const u = await createUser(t, fullName!, email!, phone, password!, 'MEMBER', now())
      await record(t, u, 'REGISTERED', 'joined the library', now(), { type: 'MEMBER', id: u.id })
      return u
    })
    await noteAttempt(db, 'register', address, now())
    return c.json(await authResponse(db, user, secret, config.jwtTtlHours, now()), 201)
  })

  app.get('/api/auth/setup', async (c) => {
    const users = await count(deps(c).db, 'select count(*) as n from users')
    return c.json({ needsSetup: users === 0, demoAccounts: false })
  })

  /** Creates the first admin account, and names the library, on a library that has no accounts yet. */
  app.post('/api/auth/setup', async (c) => {
    const { db, config, now } = deps(c)
    const v = new Check(await readJson(c))
    const fullName = v.str('fullName', { required: 'Enter your name', max: 120 })
    const email = v.str('email', { required: 'Enter your email', email: 'Enter a valid email', max: 255 })
    const password = v.str('password', PASSWORD)
    const libraryName = v.str('libraryName', { max: 120 })
    v.done()
    const { secret } = await prepare(deps(c))
    const user = await db.tx(async (t) => {
      // One setup at a time, so two visitors can't both become the first admin.
      await t.query('select pg_advisory_xact_lock(4711003)')
      if ((await count(t, 'select count(*) as n from users')) > 0) {
        throw conflict('This library is already set up. Sign in instead.')
      }
      const u = await createUser(t, fullName!, email!, null, password!, 'ADMIN', now())
      const name = blankToNull(libraryName)
      if (name) await t.query('update library_settings set library_name = $1 where id = 1', [name])
      await record(t, u, 'LIBRARY_SET_UP', 'set up the library', now())
      return u
    })
    return c.json(await authResponse(db, user, secret, config.jwtTtlHours, now()))
  })

  app.post('/api/auth/login', async (c) => {
    const { db, config, now } = deps(c)
    const v = new Check(await readJson(c))
    const email = v.str('email', { required: 'Enter your email', email: 'Enter a valid email' })
    const password = v.str('password', { required: 'Enter your password' })
    v.done()
    const address = clientAddress(c)
    const key = email!.trim().toLowerCase()
    const at = now()
    await checkLimit(db, 'signInEmail', key, at)
    await checkLimit(db, 'signInAddress', address, at)
    const user = await one<User>(db, 'select * from users where lower(email) = $1', [key])
    if (!user || !(await passwordMatches(password!, user.password_hash))) {
      await noteAttempt(db, 'signInEmail', key, at)
      await noteAttempt(db, 'signInAddress', address, at)
      throw new ApiException(401, "That email and password don't match.")
    }
    await clearAttempts(db, 'signInEmail', key)
    const { secret } = await prepare(deps(c))
    return c.json(await authResponse(db, user, secret, config.jwtTtlHours, now()))
  })

  app.get('/api/auth/me', async (c) => {
    const user = signedIn(c)
    return c.json(await userById(deps(c).db, user.id, deps(c).now()))
  })

  app.put('/api/auth/me', async (c) => {
    const user = signedIn(c)
    const v = new Check(await readJson(c))
    const fullName = v.str('fullName', { required: 'Enter your name', max: 120 })
    const phone = v.str('phone', { max: 30 })
    v.done()
    const { db, now } = deps(c)
    await db.query('update users set full_name = $2, phone = $3 where id = $1', [user.id, fullName!.trim(), blankToNull(phone)])
    return c.json(await userById(db, user.id, now()))
  })

  app.post('/api/auth/me/password', async (c) => {
    const user = signedIn(c)
    const v = new Check(await readJson(c))
    const current = v.str('currentPassword', { required: 'Enter your current password' })
    const next = v.str('newPassword', { ...PASSWORD, required: 'Use at least 8 characters' })
    v.done()
    if (!(await passwordMatches(current!, user.password_hash))) throw badRequest("Your current password isn't right.")
    await deps(c).db.query('update users set password_hash = $2 where id = $1', [user.id, await hashPassword(next!)])
    return c.body(null, 204)
  })
}
