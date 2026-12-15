import type { Hono } from 'hono'
import type { User } from '../context'
import { isStaff } from '../context'
import type { Db, Row } from '../db'
import { one } from '../db'
import { notFound } from '../errors'
import type { AppEnv, Ctx } from '../http'
import { deps, readJson, signedIn, staff } from '../http'
import { record } from '../model'
import { addDays, localDate, startOfDay } from '../time'
import { Check, idParam } from '../validate'

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** "Asha Rao" shows as "Asha R." on a leaderboard, so members don't see each other's full names. */
export function shortName(full: string): string {
  const parts = full.trim().split(/\s+/)
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0]
}

/** Books each member of a challenge finished between its first and last day. */
async function finishedCounts(db: Db, ch: Row, zone: string) {
  const from = startOfDay(ch.starts_on, zone)
  const to = startOfDay(addDays(ch.ends_on, 1), zone)
  return db.query<{ user_id: number; full_name: string; n: number }>(
    `select m.user_id, u.full_name, count(p.id) as n from challenge_members m
       join users u on u.id = m.user_id
       left join reading_progress p on p.user_id = m.user_id and p.finished_at >= $2 and p.finished_at < $3
     where m.challenge_id = $1 group by m.user_id, u.full_name order by n desc, m.user_id`,
    [ch.id, from, to])
}

async function challengeDto(db: Db, ch: Row, user: User, zone: string, today: string) {
  const counts = await finishedCounts(db, ch, zone)
  const mine = counts.find((r) => r.user_id === user.id)
  return {
    id: ch.id,
    title: ch.title,
    description: ch.description,
    goal: ch.goal,
    startsOn: ch.starts_on,
    endsOn: ch.ends_on,
    status: today < ch.starts_on ? 'UPCOMING' : today > ch.ends_on ? 'ENDED' : 'ACTIVE',
    members: counts.length,
    joined: !!mine,
    finished: mine ? Number(mine.n) : 0,
    leaders: counts.slice(0, 10).map((r) => ({ name: shortName(r.full_name), finished: Number(r.n), you: r.user_id === user.id })),
  }
}

const SELECT = "select id, title, description, goal, to_char(starts_on, 'YYYY-MM-DD') as starts_on, to_char(ends_on, 'YYYY-MM-DD') as ends_on from challenges"

/** Reading challenges: staff set a number of books and dates, members join and see how the group is doing. */
export function challengeRoutes(app: Hono<AppEnv>) {
  app.get('/api/challenges', async (c) => {
    const user = signedIn(c)
    const { db, config, now } = deps(c)
    const today = localDate(now(), config.timeZone)
    // Members see current and coming challenges and ones that ended in the last 30 days; staff see them all.
    const rows = isStaff(user)
      ? await db.query(`${SELECT} order by ends_on desc, id desc limit 100`)
      : await db.query(`${SELECT} where ends_on >= $1 order by starts_on, id`, [addDays(today, -30)])
    return c.json(await Promise.all(rows.map((r) => challengeDto(db, r, user, config.timeZone, today))))
  })

  app.post('/api/challenges', async (c) => {
    const user = staff(c)
    const { db, config, now } = deps(c)
    const v = new Check(await readJson(c))
    const title = v.str('title', { required: 'Give the challenge a name', max: 120, maxMsg: 'Use at most 120 characters' })
    const description = v.str('description', { max: 1000, maxMsg: 'Use at most 1000 characters' })
    const goal = v.int('goal', { required: 'Pick a number of books', min: 1, max: 500, minMsg: 'Pick at least 1 book', maxMsg: 'Pick at most 500 books' })
    const startsOn = v.str('startsOn', { required: 'Pick a start date', pattern: DATE, patternMsg: 'Pick a start date' })
    const endsOn = v.str('endsOn', { required: 'Pick an end date', pattern: DATE, patternMsg: 'Pick an end date' })
    if (startsOn && endsOn && DATE.test(startsOn) && DATE.test(endsOn) && endsOn < startsOn) v.fail('endsOn', 'The end date must be on or after the start date')
    v.done()
    const at = now()
    const [row] = await db.query<{ id: number }>(
      'insert into challenges (title, description, goal, starts_on, ends_on, created_by, created_at) values ($1, $2, $3, $4, $5, $6, $7) returning id',
      [title!.trim(), description?.trim() || null, goal, startsOn, endsOn, user.id, at])
    await record(db, user, 'CHALLENGE_CREATED', `set up the reading challenge "${title!.trim()}"`, at)
    const ch = await one(db, `${SELECT} where id = $1`, [row.id])
    return c.json(await challengeDto(db, ch!, user, config.timeZone, localDate(at, config.timeZone)), 201)
  })

  app.delete('/api/challenges/:id', async (c) => {
    const user = staff(c)
    const { db, now } = deps(c)
    const ch = await one(db, `${SELECT} where id = $1`, [idParam(c.req.param('id'))])
    if (!ch) throw notFound('Challenge')
    await db.query('delete from challenges where id = $1', [ch.id])
    await record(db, user, 'CHALLENGE_DELETED', `removed the reading challenge "${ch.title}"`, now())
    return c.body(null, 204)
  })

  const join = (on: boolean) => async (c: Ctx) => {
    const user = signedIn(c)
    const { db, config, now } = deps(c)
    const ch = await one(db, `${SELECT} where id = $1`, [idParam(c.req.param('id'))])
    if (!ch) throw notFound('Challenge')
    if (on) {
      await db.query('insert into challenge_members (challenge_id, user_id, joined_at) values ($1, $2, $3) on conflict do nothing', [ch.id, user.id, now()])
    } else {
      await db.query('delete from challenge_members where challenge_id = $1 and user_id = $2', [ch.id, user.id])
    }
    return c.json(await challengeDto(db, ch, user, config.timeZone, localDate(now(), config.timeZone)))
  }
  app.put('/api/challenges/:id/join', join(true))
  app.delete('/api/challenges/:id/join', join(false))
}
