import bcrypt from 'bcryptjs'
import { randomInt } from 'node:crypto'
import type { Db } from './db'
import { count, one } from './db'
import type { Role, User } from './context'
import { conflict } from './errors'
import { sign } from './jwt'
import { blankToNull } from './validate'
import { userById } from './model'

export const hashPassword = (password: string) => bcrypt.hash(password, 10)
export const passwordMatches = (password: string, hash: string) => bcrypt.compare(password, hash)

async function newCardNumber(db: Db): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const card = `LIB-${100000 + randomInt(900000)}`
    if ((await count(db, 'select count(*) as n from users where card_number = $1', [card])) === 0) return card
  }
  throw new Error("Couldn't find a free library card number")
}

/** Creates an account. Used by sign-up, the setup page and the members page. */
export async function createUser(db: Db, fullName: string, email: string, phone: string | null, password: string, role: Role, now: Date): Promise<User> {
  const normalized = email.trim().toLowerCase()
  if ((await count(db, 'select count(*) as n from users where lower(email) = $1', [normalized])) > 0) {
    throw conflict('An account with this email already exists.')
  }
  const user = await one<User>(db,
    `insert into users (email, password_hash, full_name, phone, role, card_number, status, created_at)
     values ($1, $2, $3, $4, $5, $6, 'ACTIVE', $7) returning *`,
    [normalized, await hashPassword(password), fullName.trim(), blankToNull(phone), role, await newCardNumber(db), now])
  return user!
}

/** A login token and the account, as the sign-in, sign-up and setup pages expect. */
export async function authResponse(db: Db, user: User, secret: string, ttlHours: number, now: Date) {
  // Tokens are checked against the real time, so they are issued from it too.
  const issued = Math.floor(Date.now() / 1000)
  const exp = issued + ttlHours * 3600
  const token = sign({
    iss: 'shelfwise', iat: issued, exp, sub: String(user.id), email: user.email, name: user.full_name, roles: [user.role],
  }, secret)
  return { token, expiresAt: new Date(exp * 1000), user: await userById(db, user.id, now) }
}
