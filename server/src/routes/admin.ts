import type { Hono } from 'hono'
import { hashPassword } from '../accounts'
import { addCopies, createBook, deleteBook, dropStored, readBook } from '../books'
import { count, one } from '../db'
import { ApiException, badRequest, conflict, notFound } from '../errors'
import { parseRecord, readUrlFor } from '../gutenberg'
import type { AppEnv } from '../http'
import { admin, deps, readJson } from '../http'
import { bookDetail, loadSettings, page, record, requireBook } from '../model'
import { storeTexts, textStatus } from '../texts'
import { addDays, localDate, startOfDay } from '../time'
import { Check, clamp, idParam, intParam } from '../validate'

const BULK_ACTIONS = ['DELETE', 'SET_GENRE', 'ADD_COPY'] as const
const UNREADABLE = "The request couldn't be read. Please check the values and try again."

export function adminRoutes(app: Hono<AppEnv>) {
  app.get('/api/admin/overview', async (c) => {
    admin(c)
    const { db, config, now } = deps(c)
    const zone = config.timeZone
    const r = (await one(db, `select
        (select count(*) from users) as users,
        (select count(*) from users where role = 'ADMIN') as admins,
        (select count(*) from users where role = 'LIBRARIAN') as librarians,
        (select count(*) from users where role = 'MEMBER') as members,
        (select count(*) from users where status = 'SUSPENDED') as suspended,
        (select count(*) from books) as titles,
        (select count(*) from copies) as copies,
        (select count(*) from books where read_url like 'https://www.gutenberg.org/ebooks/%') as free_books,
        (select count(*) from book_texts) as texts,
        (select count(distinct user_id) from reading_progress) as readers,
        (select count(*) from reading_progress) as started,
        (select count(*) from reading_progress where finished_at is not null) as finished,
        (select count(*) from reviews) as reviews`))!
    const today = localDate(now(), zone)
    const first = addDays(today, -29)
    const days = new Map<string, number>()
    for (let d = first; d <= today; d = addDays(d, 1)) days.set(d, 0)
    const created = await db.query<{ created_at: Date }>('select created_at from users where created_at >= $1', [startOfDay(first, zone)])
    for (const u of created) {
      const d = localDate(new Date(u.created_at), zone)
      if (days.has(d)) days.set(d, days.get(d)! + 1)
    }
    const mostRead = await db.query(
      `select b.id, b.title, b.authors, b.cover_url, count(*) as readers from reading_progress p join books b on b.id = p.book_id
       group by b.id, b.title, b.authors, b.cover_url order by count(*) desc, b.id limit 5`)
    const n = (k: string) => Number(r[k])
    return c.json({
      users: { total: n('users'), admins: n('admins'), librarians: n('librarians'), members: n('members'), suspended: n('suspended') },
      books: { titles: n('titles'), copies: n('copies'), freeBooks: n('free_books'), textsStored: n('texts') },
      reading: { readers: n('readers'), booksStarted: n('started'), booksFinished: n('finished') },
      reviews: n('reviews'),
      signupsByDay: [...days].map(([date, count]) => ({ date, count })),
      mostRead: mostRead.map((m) => ({ bookId: m.id, title: m.title, authors: m.authors, coverUrl: m.cover_url, readers: Number(m.readers) })),
    })
  })

  app.get('/api/admin/activity', async (c) => {
    admin(c)
    const { db } = deps(c)
    const q = c.req.query('q')
    const action = c.req.query('action')
    const pageNo = Math.max(intParam(c.req.query('page'), 0), 0)
    const size = clamp(intParam(c.req.query('size'), 30))
    const where: string[] = []
    const params: unknown[] = []
    if (q && q.trim() !== '') {
      params.push(`%${q.trim().toLowerCase()}%`)
      where.push(`(lower(actor_name) like $${params.length} or lower(details) like $${params.length})`)
    }
    if (action && action.trim() !== '') {
      params.push(action)
      where.push(`action = $${params.length}`)
    }
    const filter = where.length ? ` where ${where.join(' and ')}` : ''
    const total = await count(db, `select count(*) as n from activities${filter}`, params)
    const rows = await db.query(`select * from activities${filter} order by created_at desc, id desc limit ${size} offset ${pageNo * size}`, params)
    return c.json(page(rows.map(activityDto), pageNo, size, total))
  })

  app.get('/api/admin/activity/actions', async (c) => {
    admin(c)
    const rows = await deps(c).db.query<{ action: string }>('select distinct action from activities order by action')
    return c.json(rows.map((r) => r.action))
  })

  app.get('/api/admin/reviews', async (c) => {
    admin(c)
    const { db } = deps(c)
    const q = (c.req.query('q') ?? '').trim().toLowerCase()
    const rating = intParam(c.req.query('rating'), 0)
    const pageNo = Math.max(intParam(c.req.query('page'), 0), 0)
    const size = clamp(intParam(c.req.query('size'), 20))
    const filter = ` where ($1 = '' or lower(b.title) like '%' || $1 || '%' or lower(u.full_name) like '%' || $1 || '%'
        or lower(coalesce(r.comment, '')) like '%' || $1 || '%') and ($2 = 0 or r.rating = $2)`
    const from = ' from reviews r join books b on b.id = r.book_id join users u on u.id = r.member_id'
    const total = await count(db, `select count(*) as n${from}${filter}`, [q, rating])
    const rows = await db.query(
      `select r.*, b.title as book_title, u.full_name as member_name${from}${filter}
       order by r.created_at desc, r.id desc limit ${size} offset ${pageNo * size}`, [q, rating])
    return c.json(page(rows.map((r) => ({
      id: r.id, bookId: r.book_id, bookTitle: r.book_title, memberId: r.member_id, memberName: r.member_name,
      rating: r.rating, comment: r.comment, createdAt: r.created_at,
    })), pageNo, size, total))
  })

  app.post('/api/admin/users/:id/password', async (c) => {
    const actor = admin(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    const v = new Check(await readJson(c))
    const password = v.str('newPassword', { required: 'must not be blank', min: 8, max: 100, minMsg: 'Use at least 8 characters', maxMsg: 'Use at least 8 characters' })
    v.done()
    const hash = await hashPassword(password!)
    await db.tx(async (tx) => {
      const u = await one<{ full_name: string }>(tx, 'select full_name from users where id = $1 for update', [id])
      if (!u) throw notFound('Account')
      await tx.query('update users set password_hash = $2 where id = $1', [id, hash])
      await record(tx, actor, 'PASSWORD_RESET', `set a new password for ${u.full_name}`, now())
    })
    return c.body(null, 204)
  })

  // Runs one action over many books. Each book succeeds or fails on its own.
  app.post('/api/admin/books/bulk', async (c) => {
    const actor = admin(c)
    const { db, storage, now } = deps(c)
    const v = new Check(await readJson(c))
    const rawIds = v.body.ids
    if (rawIds !== undefined && rawIds !== null && (!Array.isArray(rawIds) || rawIds.some((x) => !Number.isInteger(x)))) {
      throw new ApiException(400, UNREADABLE)
    }
    const ids = (rawIds ?? []) as number[]
    if (ids.length === 0) v.fail('ids', 'Pick at least one book')
    else if (ids.length > 500) v.fail('ids', 'size must be between 0 and 500')
    const action = v.oneOf('action', BULK_ACTIONS, 'Pick an action')
    const genre = v.str('genre', { max: 60 })
    v.done()
    if (action === 'SET_GENRE' && (genre === null || genre.trim() === '')) throw badRequest('Pick a genre.')
    let done = 0
    let skipped = 0
    const errors: string[] = []
    for (const id of [...new Set(ids)]) {
      try {
        if (action === 'DELETE') {
          const keys = await db.tx((tx) => deleteBook(tx, id, actor, now()))
          await dropStored(storage, keys)
        } else if (action === 'SET_GENRE') {
          await db.tx(async (tx) => {
            const b = await requireBook(tx, id)
            await tx.query('update books set genre = $2, updated_at = $3 where id = $1', [id, genre!.trim(), now()])
            await record(tx, actor, 'BOOK_UPDATED', `moved ${b.title} to ${genre!.trim()}`, now(), { type: 'BOOK', id })
          })
        } else {
          await db.tx(async (tx) => {
            const b = await requireBook(tx, id)
            await addCopies(tx, id, 1, null, await loadSettings(tx), now())
            await record(tx, actor, 'COPIES_ADDED', `added 1 copy of ${b.title}`, now(), { type: 'BOOK', id })
          })
        }
        done++
      } catch (e) {
        if (!(e instanceof ApiException)) throw e
        skipped++
        if (errors.length < 20) {
          const b = await one<{ title: string }>(db, 'select title from books where id = $1', [id])
          errors.push(`${b?.title ?? `Book ${id}`}: ${e.message}`)
        }
      }
    }
    return c.json({ done, skipped, errors })
  })

  app.get('/api/admin/texts', async (c) => {
    admin(c)
    return c.json(await textStatus(deps(c)))
  })

  app.post('/api/admin/texts', async (c) => {
    admin(c)
    const v = new Check(await readJson(c))
    const limit = v.int('limit', { required: 'must not be null', min: 1, max: 2000, minMsg: 'Pick at least 1 book', maxMsg: 'Pick at most 2000 books' })
    v.done()
    return c.json(await storeTexts(deps(c), limit!))
  })

  // Adds any public-domain book from Project Gutenberg by its ebook number.
  app.post('/api/admin/gutenberg', async (c) => {
    const actor = admin(c)
    const { db, gutenberg, now } = deps(c)
    const v = new Check(await readJson(c))
    const gid = v.int('gutenbergId', { required: 'Enter a Project Gutenberg book number', min: 1, max: 10_000_000, minMsg: 'Enter a valid book number', maxMsg: 'Enter a valid book number' })
    const copies = v.int('copies', { min: 0, max: 50, minMsg: 'must be greater than or equal to 0', maxMsg: 'must be less than or equal to 50' })
    v.done()
    const readUrl = readUrlFor(gid!)
    if ((await count(db, 'select count(*) as n from books where read_url = $1', [readUrl])) > 0) {
      throw conflict('That book is already in the catalogue.')
    }
    const rdf = await gutenberg.fetchRdf(gid!)
    const r = rdf === null ? null : parseRecord(rdf)
    if (!r) throw notFound(`Project Gutenberg book ${gid}`)
    if (!r.text) throw badRequest("That Project Gutenberg item isn't a book (it may be audio or a picture).")
    if (!r.publicDomain) throw badRequest("That book is still under copyright, so it can't be added.")
    const book = new Check({
      isbn: null, title: r.title, subtitle: r.subtitle, authors: r.authors, publisher: 'Project Gutenberg', publishedYear: null,
      genre: r.genre, language: r.language, pages: null, description: r.description, coverUrl: r.coverUrl, tags: r.tags,
      copies: copies ?? 1, shelfLocation: null, readUrl,
    })
    const input = readBook(book)
    book.done()
    const detail = await db.tx(async (tx) => {
      const s = await loadSettings(tx)
      const id = await createBook(tx, input, actor, s, now())
      await record(tx, actor, 'BOOK_IMPORTED', `added ${r.title} from Project Gutenberg`, now(), { type: 'BOOK', id })
      return bookDetail(tx, id, actor, s, now())
    })
    return c.json(detail, 201)
  })
}

export function activityDto(a: Record<string, unknown>) {
  return {
    id: a.id, actorName: a.actor_name, action: a.action, details: a.details, createdAt: a.created_at,
    entityType: a.entity_type ?? null, entityId: a.entity_id ?? null,
  }
}
