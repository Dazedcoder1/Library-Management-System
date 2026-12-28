import type { Db } from './db'
import { count } from './db'
import { ApiException } from './errors'
import type { Ctx } from './http'

const MINUTE = 60_000

/** How many tries each kind of key gets in its window before the next one is refused. */
const RULES = {
  /** Wrong passwords for one email address: guards one account against guessing. */
  signInEmail: { max: 10, windowMs: 15 * MINUTE },
  /** Wrong passwords from one network address, across all accounts. */
  signInAddress: { max: 50, windowMs: 15 * MINUTE },
  /** New accounts from one network address. */
  register: { max: 20, windowMs: 60 * MINUTE },
} as const
export type LimitKind = keyof typeof RULES

/**
 * The caller's network address as the hosting platform reports it, or null when there is none (tests, local runs).
 * Only the first address in x-forwarded-for is the client's; the rest are proxies.
 */
export function clientAddress(c: Ctx): string | null {
  const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
  const real = c.req.header('x-real-ip')?.trim()
  const ip = forwarded || real || ''
  return ip && ip.length <= 64 ? ip : null
}

function keyFor(kind: LimitKind, value: string) {
  return `${kind}:${value.toLowerCase()}`.slice(0, 200)
}

/** Refuses with 429 when `value` has used up its tries for this kind. A null value (no address known) isn't limited. */
export async function checkLimit(db: Db, kind: LimitKind, value: string | null, now: Date) {
  if (value === null) return
  const rule = RULES[kind]
  const since = new Date(now.getTime() - rule.windowMs)
  const used = await count(db, 'select count(*) as n from rate_limit_events where key = $1 and at > $2', [keyFor(kind, value), since])
  if (used >= rule.max) {
    const minutes = Math.round(rule.windowMs / MINUTE)
    throw new ApiException(429, `Too many attempts. Please wait ${minutes} minutes and try again.`)
  }
}

/** Counts one try against `value`. */
export async function noteAttempt(db: Db, kind: LimitKind, value: string | null, now: Date) {
  if (value === null) return
  await db.query('insert into rate_limit_events (key, at) values ($1, $2)', [keyFor(kind, value), now])
}

/** Forgets the tries against `value`, after it succeeds. */
export async function clearAttempts(db: Db, kind: LimitKind, value: string) {
  await db.query('delete from rate_limit_events where key = $1', [keyFor(kind, value)])
}

/** Drops tries older than any window, so the table stays small. Run by the scheduled job. */
export async function pruneAttempts(db: Db, now: Date) {
  await db.query('delete from rate_limit_events where at < $1', [new Date(now.getTime() - 24 * 60 * MINUTE)])
}
