import type { Hono } from 'hono'
import type { User } from '../context'
import type { Db, Row } from '../db'
import { count, one } from '../db'
import { notFound } from '../errors'
import type { AppEnv, Ctx } from '../http'
import { deps, readJson, signedIn } from '../http'
import { BOOK_SELECT, bookSummary } from '../model'
import { bookText } from '../texts'
import { addDays, localDate, startOfDay } from '../time'
import { Check, idParam } from '../validate'

/** A finished book is one read to at least this percent. */
const FINISHED = 98

function readingDto(r: Row) {
  return {
    bookId: r.book_id,
    title: r.title,
    authors: r.authors,
    coverUrl: r.cover_url,
    genre: r.genre,
    position: r.position,
    percent: Number(r.percent),
    startedAt: r.started_at,
    updatedAt: r.updated_at,
    finishedAt: r.finished_at,
  }
}

const READING_SELECT = `
  select p.*, b.title, b.authors, b.cover_url, b.genre from reading_progress p join books b on b.id = p.book_id`

async function stats(db: Db, user: User, zone: string, now: Date) {
  const yearStart = startOfDay(`${localDate(now, zone).slice(0, 4)}-01-01`, zone)
  const fresh = await one<{ reading_goal: number | null }>(db, 'select reading_goal from users where id = $1', [user.id])
  const r = await one(db, `select
      (select count(*) from reading_progress where user_id = $1 and finished_at >= $2) as this_year,
      (select count(*) from reading_progress where user_id = $1 and finished_at is not null) as total,
      (select count(*) from reading_progress where user_id = $1 and finished_at is null) as in_progress,
      (select count(*) from favorites where user_id = $1) as saved`, [user.id, yearStart])
  const days = (await db.query<{ day: string }>(
    "select to_char(day, 'YYYY-MM-DD') as day from reading_days where user_id = $1 order by day desc limit 400", [user.id])).map((d) => d.day)
  const genres = await one(db, `select count(distinct b.genre) as n from reading_progress p join books b on b.id = p.book_id
      where p.user_id = $1 and p.finished_at is not null and b.genre is not null`, [user.id])
  return {
    readingGoal: fresh?.reading_goal ?? null,
    finishedThisYear: Number(r!.this_year),
    finishedTotal: Number(r!.total),
    inProgress: Number(r!.in_progress),
    saved: Number(r!.saved),
    ...streaks(days, localDate(now, zone)),
    genresFinished: Number(genres!.n),
  }
}

/**
 * Reading streaks from the days someone read, newest first. A streak still counts today when the last
 * reading day was yesterday, so it doesn't break before they've had a chance to read.
 */
export function streaks(days: string[], today: string) {
  const set = new Set(days)
  let current = 0
  let day = set.has(today) ? today : addDays(today, -1)
  while (set.has(day)) {
    current++
    day = addDays(day, -1)
  }
  let best = 0
  let run = 0
  let prev: string | null = null
  for (const d of [...days].sort()) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1
    best = Math.max(best, run)
    prev = d
  }
  const since = addDays(today, -34)
  return { streakDays: current, bestStreak: Math.max(best, current), recentDays: days.filter((d) => d >= since).sort() }
}

export function readingRoutes(app: Hono<AppEnv>) {
  // The whole text of a free book with its chapters. Anyone can read; signing in saves your place.
  app.get('/api/books/:id{[0-9]+}/text', async (c) => {
    const text = await bookText(deps(c), idParam(c.req.param('id')))
    c.header('Cache-Control', 'max-age=3600, public')
    return c.json(text)
  })

  app.put('/api/me/reading/:bookId', async (c) => {
    const reader = signedIn(c)
    const { db, now, config } = deps(c)
    const bookId = idParam(c.req.param('bookId'))
    const v = new Check(await readJson(c))
    const position = v.int('position', { required: 'must not be null', min: 0, minMsg: 'must be greater than or equal to 0' })
    const percentRaw = v.num('percent', { required: 'must not be null' })
    if (percentRaw !== null && percentRaw < 0) v.fail('percent', 'must be greater than or equal to 0')
    if (percentRaw !== null && percentRaw > 100) v.fail('percent', 'must be less than or equal to 100')
    v.done()
    const percent = Math.round(percentRaw! * 100) / 100
    const row = await db.tx(async (tx) => {
      if (!(await one(tx, 'select id from books where id = $1', [bookId]))) throw notFound('Book')
      const at = now()
      await tx.query(
        `insert into reading_progress (user_id, book_id, position, percent, started_at, updated_at, finished_at)
         values ($1, $2, $3, $4::numeric, $5::timestamptz, $5::timestamptz, case when $4::numeric >= $6::numeric then $5::timestamptz end)
         on conflict (user_id, book_id) do update set position = excluded.position, percent = excluded.percent,
           updated_at = excluded.updated_at,
           finished_at = coalesce(reading_progress.finished_at, excluded.finished_at)`,
        [reader.id, bookId, position, percent, at, FINISHED])
      await tx.query('insert into reading_days (user_id, day) values ($1, $2) on conflict do nothing', [reader.id, localDate(at, config.timeZone)])
      return one(tx, `${READING_SELECT} where p.user_id = $1 and p.book_id = $2`, [reader.id, bookId])
    })
    return c.json(readingDto(row!))
  })

  app.delete('/api/me/reading/:bookId', async (c) => {
    const reader = signedIn(c)
    await deps(c).db.query('delete from reading_progress where user_id = $1 and book_id = $2', [reader.id, idParam(c.req.param('bookId'))])
    return c.body(null, 204)
  })

  app.get('/api/me/reading', async (c) => {
    const reader = signedIn(c)
    const rows = await deps(c).db.query(`${READING_SELECT} where p.user_id = $1 order by p.updated_at desc, p.id desc`, [reader.id])
    return c.json(rows.map(readingDto))
  })

  app.get('/api/me/stats', async (c) => {
    const user = signedIn(c)
    const { db, config, now } = deps(c)
    return c.json(await stats(db, user, config.timeZone, now()))
  })

  app.put('/api/me/goal', async (c) => {
    const user = signedIn(c)
    const { db, config, now } = deps(c)
    const v = new Check(await readJson(c))
    const goal = v.int('goal', { min: 1, max: 1000, minMsg: 'Pick at least 1 book', maxMsg: 'Pick at most 1000 books' })
    v.done()
    await db.query('update users set reading_goal = $2 where id = $1', [user.id, goal])
    return c.json(await stats(db, user, config.timeZone, now()))
  })

  app.get('/api/me/favorites', async (c) => {
    const user = signedIn(c)
    const rows = await deps(c).db.query(
      `${BOOK_SELECT} join favorites f on f.book_id = b.id where f.user_id = $1 order by f.created_at desc, b.id`, [user.id])
    return c.json(rows.map(bookSummary))
  })

  const favorite = (on: boolean) => async (c: Ctx) => {
    const user = signedIn(c)
    const { db, now } = deps(c)
    const bookId = idParam(c.req.param('id'))
    if ((await count(db, 'select count(*) as n from books where id = $1', [bookId])) === 0) throw notFound('Book')
    if (on) {
      await db.query('insert into favorites (user_id, book_id, created_at) values ($1, $2, $3) on conflict do nothing', [user.id, bookId, now()])
    } else {
      await db.query('delete from favorites where user_id = $1 and book_id = $2', [user.id, bookId])
    }
    return c.body(null, 204)
  }
  app.put('/api/books/:id/favorite', favorite(true))
  app.delete('/api/books/:id/favorite', favorite(false))
}
