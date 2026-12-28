import type { Hono } from 'hono'
import { addCopies, createBook, deleteBook, dropStored, normalizeIsbn, readBook, refreshRating, updateBook, type BookInput } from '../books'
import { isStaff } from '../context'
import { count, one } from '../db'
import { ApiException, badRequest, conflict, forbidden, notFound } from '../errors'
import { cleanIsbn, isbnForms } from '../metadata'
import type { AppEnv } from '../http'
import { activeUser, deps, readJson, signedIn, staff } from '../http'
import {
  BOOK_SELECT, COPY_SELECT, REVIEW_SELECT, bookDetail, bookSummary, copyDto, loadSettings, page, record, releaseCopy,
  requireBook, reviewDto, unreadyHoldOnCopy,
  alertStaff,
} from '../model'
import { Check, blankToNull, clamp, idParam, intParam } from '../validate'

const UNREADABLE = "The request couldn't be read. Please check the values and try again."
export const STAFF_SETTABLE = ['AVAILABLE', 'DAMAGED', 'LOST', 'WITHDRAWN']
export const COPY_STATUSES = ['AVAILABLE', 'ON_LOAN', 'ON_HOLD_SHELF', 'DAMAGED', 'LOST', 'WITHDRAWN']
export const COPY_CONDITIONS = ['NEW', 'GOOD', 'FAIR', 'POOR'] as const

export const CSV_HEADER = ['isbn', 'title', 'subtitle', 'authors', 'publisher', 'publishedYear', 'genre', 'language', 'pages',
  'description', 'coverUrl', 'tags', 'copies', 'readUrl', 'price', 'buyUrl']

export function bookRoutes(app: Hono<AppEnv>) {
  app.get('/api/books', async (c) => {
    const { db } = deps(c)
    const q = c.req.query()
    const where: string[] = []
    const params: unknown[] = []
    const add = (value: unknown) => {
      params.push(value)
      return `$${params.length}`
    }
    if (q.q && q.q.trim() !== '') {
      for (const word of q.q.trim().toLowerCase().split(/\s+/)) {
        const p = add(`%${word.replace(/[%_]/g, '')}%`)
        where.push(`(lower(b.title) like ${p} or lower(b.authors) like ${p} or lower(coalesce(b.subtitle, '')) like ${p}
          or lower(coalesce(b.isbn, '')) like ${p} or lower(coalesce(b.tags, '')) like ${p})`)
      }
    }
    if (q.genre && q.genre.trim() !== '') where.push(`lower(b.genre) = ${add(q.genre.trim().toLowerCase())}`)
    if (q.language && q.language.trim() !== '') where.push(`lower(b.language) = ${add(q.language.trim().toLowerCase())}`)
    const yearFrom = intParam(q.yearFrom, null)
    const yearTo = intParam(q.yearTo, null)
    if (yearFrom !== null) where.push(`b.published_year >= ${add(yearFrom)}`)
    if (yearTo !== null) where.push(`b.published_year <= ${add(yearTo)}`)
    if (q.available !== undefined && q.available !== '' && !['true', 'false'].includes(q.available)) throw new ApiException(400, UNREADABLE)
    if (q.available === 'true') where.push("exists (select 1 from copies c where c.book_id = b.id and c.status = 'AVAILABLE')")
    if (q.paid !== undefined && q.paid !== '' && !['true', 'false'].includes(q.paid)) throw new ApiException(400, UNREADABLE)
    if (q.paid === 'true') where.push('b.price is not null')
    if (q.paid === 'false') where.push('b.price is null')
    const order = {
      title: 'b.title asc',
      newest: 'b.published_year desc nulls last, b.title asc',
      popular: 'b.loan_count desc, b.title asc',
      rating: 'b.rating_avg desc, b.rating_count desc, b.title asc',
      price: 'b.price asc nulls last, b.title asc',
      priceDesc: 'b.price desc nulls last, b.title asc',
    }[q.sort ?? ''] ?? 'b.created_at desc, b.id desc'
    const pageNo = Math.max(intParam(q.page, 0), 0)
    const size = clamp(intParam(q.size, 24))
    const filter = where.length ? ` where ${where.join(' and ')}` : ''
    const total = await count(db, `select count(*) as n from books b${filter}`, params)
    const rows = await db.query(`${BOOK_SELECT}${filter} order by ${order}, b.id limit ${size} offset ${pageNo * size}`, params)
    return c.json(page(rows.map(bookSummary), pageNo, size, total))
  })

  app.get('/api/books/genres', async (c) => {
    const rows = await deps(c).db.query<{ genre: string; n: number }>(
      'select genre, count(*) as n from books where genre is not null group by genre order by count(*) desc, genre')
    return c.json(rows.map((r) => ({ genre: r.genre, count: Number(r.n) })))
  })

  app.get('/api/books/:id{[0-9]+}', async (c) => {
    const { db, now } = deps(c)
    const s = await loadSettings(db)
    return c.json(await bookDetail(db, idParam(c.req.param('id')), c.get('user'), s, now()))
  })

  app.get('/api/books/:id{[0-9]+}/similar', async (c) => {
    const { db } = deps(c)
    const b = await requireBook(db, idParam(c.req.param('id')))
    const firstAuthor = String(b.authors).split(',')[0].trim().toLowerCase()
    const rows = await db.query(
      `${BOOK_SELECT} where b.id <> $1 and (b.genre = $2 or lower(b.authors) like $3)
       order by b.loan_count desc, b.rating_avg desc, b.id limit 6`,
      [b.id, b.genre ?? '', `%${firstAuthor}%`])
    return c.json(rows.map(bookSummary))
  })

  app.post('/api/books', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const v = new Check(await readJson(c))
    const input = readBook(v)
    v.done()
    const detail = await db.tx(async (tx) => {
      const s = await loadSettings(tx)
      const id = await createBook(tx, input, actor, s, now())
      return bookDetail(tx, id, actor, s, now())
    })
    return c.json(detail, 201)
  })

  app.put('/api/books/:id', async (c) => {
    const actor = staff(c)
    const { db, storage, now } = deps(c)
    const id = idParam(c.req.param('id'))
    const v = new Check(await readJson(c))
    const input = readBook(v)
    v.done()
    let drop: string | null = null
    const detail = await db.tx(async (tx) => {
      const existing = await one(tx, 'select * from books where id = $1 for update', [id])
      if (!existing) throw notFound('Book')
      drop = await updateBook(tx, existing, input, now())
      await record(tx, actor, 'BOOK_UPDATED', `updated ${input.title.trim()}`, now(), { type: 'BOOK', id })
      return bookDetail(tx, id, actor, await loadSettings(tx), now())
    })
    await dropStored(storage, [drop])
    return c.json(detail)
  })

  app.delete('/api/books/:id', async (c) => {
    const actor = staff(c)
    const { db, storage, now } = deps(c)
    const id = idParam(c.req.param('id'))
    const keys = await db.tx((tx) => deleteBook(tx, id, actor, now()))
    await dropStored(storage, keys)
    return c.body(null, 204)
  })

  app.post('/api/books/:id/copies', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    const v = new Check(await readJson(c))
    const n = v.int('count', { required: 'must not be null', min: 1, max: 50, minMsg: 'Add at least one copy', maxMsg: 'Add at most 50 copies at once' })
    const shelf = v.str('shelfLocation', { max: 60 })
    v.done()
    const copies = await db.tx(async (tx) => {
      const b = await requireBook(tx, id)
      const s = await loadSettings(tx)
      const ids = await addCopies(tx, id, n!, shelf, s, now())
      await record(tx, actor, 'COPIES_ADDED', `added ${n} ${n === 1 ? 'copy' : 'copies'} of ${b.title}`, now(), { type: 'BOOK', id })
      return tx.query(`${COPY_SELECT} where c.id = any($1::bigint[]) order by c.id`, [ids])
    })
    return c.json(copies.map(copyDto), 201)
  })

  app.patch('/api/copies/:id', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    const v = new Check(await readJson(c))
    const status = v.oneOf('status', COPY_STATUSES)
    const shelf = v.str('shelfLocation', { max: 60 })
    const condition = v.oneOf('condition', COPY_CONDITIONS)
    v.done()
    const copy = await db.tx(async (tx) => {
      const cp = await one(tx, 'select c.*, b.title from copies c join books b on b.id = c.book_id where c.id = $1 for update', [id])
      if (!cp) throw notFound('Copy')
      if (status !== null && status !== cp.status) {
        if (!STAFF_SETTABLE.includes(status)) throw badRequest('Use checkout, return or holds to change that status.')
        if (cp.status === 'ON_LOAN') throw conflict('This copy is on loan. Return it or mark the loan lost first.')
        if (cp.status === 'ON_HOLD_SHELF') await unreadyHoldOnCopy(tx, id)
        await tx.query('update copies set status = $2 where id = $1', [id, status])
        if (status === 'AVAILABLE') await releaseCopy(tx, id, await loadSettings(tx), now())
        if (status === 'DAMAGED' || status === 'LOST') {
          const at = now()
          await alertStaff(tx, status === 'DAMAGED' ? 'STAFF_DAMAGED' : 'STAFF_LOST',
            `${status === 'DAMAGED' ? 'Marked damaged' : 'Marked lost'}: ${cp.title}`, `Copy ${cp.barcode} was taken off the shelf.`,
            `/copies?status=${status}&q=${encodeURIComponent(cp.barcode)}`, `${status.toLowerCase()}:${id}:${at.getTime()}`, at, actor.id)
        }
        await record(tx, actor, 'COPY_STATUS',
          `marked copy ${cp.barcode} of ${cp.title} as ${status.toLowerCase().replace(/_/g, ' ')}`, now(), { type: 'BOOK', id: cp.book_id })
      }
      if (shelf !== null) await tx.query('update copies set shelf_location = $2 where id = $1', [id, blankToNull(shelf)])
      if (condition !== null && condition !== cp.condition) {
        await tx.query('update copies set condition = $2 where id = $1', [id, condition])
        await record(tx, actor, 'COPY_CONDITION', `noted copy ${cp.barcode} of ${cp.title} as in ${condition.toLowerCase()} condition`, now(),
          { type: 'BOOK', id: cp.book_id })
      }
      return one(tx, `${COPY_SELECT} where c.id = $1`, [id])
    })
    return c.json(copyDto(copy!))
  })

  app.delete('/api/copies/:id', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    await db.tx(async (tx) => {
      const cp = await one(tx, 'select c.*, b.title from copies c join books b on b.id = c.book_id where c.id = $1 for update', [id])
      if (!cp) throw notFound('Copy')
      if (cp.status === 'ON_LOAN') throw conflict('This copy is on loan.')
      if ((await count(tx, "select count(*) as n from loans where copy_id = $1 and status in ('RETURNED', 'LOST')", [id])) > 0) {
        throw conflict('This copy has lending history. Mark it withdrawn instead.')
      }
      await unreadyHoldOnCopy(tx, id)
      await tx.query('delete from copies where id = $1', [id])
      await record(tx, actor, 'COPY_DELETED', `deleted copy ${cp.barcode} of ${cp.title}`, now(), { type: 'BOOK', id: cp.book_id })
    })
    return c.body(null, 204)
  })

  app.get('/api/books/export', async (c) => {
    staff(c)
    const rows = await deps(c).db.query(
      `select b.*, (select count(*) from copies c where c.book_id = b.id) as copy_count from books b order by b.title, b.id`)
    let out = CSV_HEADER.join(',') + '\r\n'
    for (const b of rows) {
      const cells = [b.isbn, b.title, b.subtitle, b.authors, b.publisher, b.published_year?.toString() ?? '', b.genre, b.language,
        b.pages?.toString() ?? '', b.description, b.cover_url, b.tags, String(Number(b.copy_count)), b.read_url,
        b.price === null ? '' : Number(b.price).toFixed(2), b.buy_url]
      out += cells.map(quote).join(',') + '\r\n'
    }
    return c.body('﻿' + out, 200, {
      'Content-Type': 'text/csv;charset=UTF-8',
      'Content-Disposition': 'attachment; filename="catalogue.csv"',
    })
  })

  app.post('/api/books/import', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const file = await uploadedFile(c.req.raw)
    if (!file || file.size === 0) throw badRequest('Choose a CSV file to import.')
    const rows = parseCsv(await file.text())
    if (rows.length === 0) throw badRequest('The file is empty.')
    const col = new Map<string, number>()
    rows[0].forEach((h, i) => col.set(h.replace(/﻿/g, '').trim().toLowerCase(), i))
    if (!col.has('title') || !col.has('authors')) {
      throw badRequest("The first row must be a header with at least 'title' and 'authors' columns.")
    }
    // With ?dryRun=true every row is checked and written inside a transaction that is then rolled back, so staff
    // see exactly what would be imported and which rows would fail before anything changes.
    const dryRun = c.req.query('dryRun') === 'true'
    const run = db.tx(async (tx) => {
      const s = await loadSettings(tx)
      let imported = 0
      let skipped = 0
      const errors: string[] = []
      const seen = new Set<string>()
      for (let r = 1; r < rows.length; r++) {
        const row = rows[r]
        if (row.every((f) => f.trim() === '')) continue
        const line = r + 1
        const get = (name: string) => {
          const i = col.get(name)
          if (i === undefined || i >= row.length) return null
          const value = row[i].trim()
          return value === '' ? null : value
        }
        const isbn = normalizeIsbn(get('isbn'))
        const forms = isbn === null ? [] : cleanIsbn(isbn) ? isbnForms(isbn) : [isbn]
        if (
          isbn !== null &&
          (forms.some((f) => seen.has(f)) ||
            (await count(tx, `select count(*) as n from books where isbn in (${forms.map((_, i) => `$${i + 1}`).join(', ')})`, forms)) > 0)
        ) {
          skipped++
          errors.push(`Row ${line}: ISBN ${isbn} is already in the catalogue, skipped.`)
          continue
        }
        for (const f of forms) seen.add(f)
        let input: BookInput
        try {
          const ints = ['publishedyear', 'pages', 'copies'].map((name) => {
            const value = get(name)
            if (value === null) return null
            if (!/^[+-]?\d{1,9}$/.test(value)) throw new NumberError()
            return Number(value)
          })
          const tags = get('tags')
          const v = new Check({
            isbn, title: get('title'), subtitle: get('subtitle'), authors: get('authors'), publisher: get('publisher'),
            publishedYear: ints[0], genre: get('genre'), language: get('language'), pages: ints[1],
            description: get('description'), coverUrl: get('coverurl'), tags: tags === null ? null : tags.split(';'),
            copies: ints[2] ?? 1, shelfLocation: null, readUrl: get('readurl'),
            price: get('price'), buyUrl: get('buyurl'),
          })
          input = readBook(v)
          v.done()
        } catch (e) {
          skipped++
          if (e instanceof NumberError) {
            errors.push(`Row ${line}: a number column has text in it.`)
          } else if (e instanceof ApiException && e.fieldErrors) {
            const [field, message] = Object.entries(e.fieldErrors)[0]
            errors.push(`Row ${line}: ${field} - ${message}`)
          } else {
            throw e
          }
          continue
        }
        await createBook(tx, input, null, s, now())
        imported++
      }
      const outcome = { imported, skipped, errors: errors.slice(0, 50) }
      if (dryRun) throw new DryRun(outcome)
      if (imported > 0) await record(tx, actor, 'IMPORT', `imported ${imported} books from a CSV file`, now())
      return outcome
    })
    try {
      return c.json(await run)
    } catch (e) {
      if (e instanceof DryRun) return c.json({ ...e.outcome, dryRun: true })
      throw e
    }
  })

  // ---- reviews ----

  app.get('/api/books/:id{[0-9]+}/reviews', async (c) => {
    const { db } = deps(c)
    const id = idParam(c.req.param('id'))
    await requireBook(db, id)
    const viewer = c.get('user')
    const rows = await db.query(`${REVIEW_SELECT} where r.book_id = $1 order by r.created_at desc, r.id desc`, [id])
    return c.json(rows.map((r) => reviewDto(r, viewer)))
  })

  app.post('/api/books/:id/reviews', async (c) => {
    const member = activeUser(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    const v = new Check(await readJson(c))
    const rating = v.int('rating', { required: 'Pick a rating', min: 1, max: 5, minMsg: 'Pick 1 to 5 stars', maxMsg: 'Pick 1 to 5 stars' })
    const comment = v.str('comment', { max: 2000, maxMsg: 'Keep the review under 2000 characters' })
    v.done()
    const review = await db.tx(async (tx) => {
      await requireBook(tx, id)
      const existing = await one<{ id: number }>(tx, 'select id from reviews where book_id = $1 and member_id = $2 for update', [id, member.id])
      if (existing) {
        await tx.query('update reviews set rating = $2, comment = $3, created_at = $4 where id = $1',
          [existing.id, rating, blankToNull(comment), now()])
      } else {
        await tx.query('insert into reviews (book_id, member_id, rating, comment, created_at) values ($1, $2, $3, $4, $5)',
          [id, member.id, rating, blankToNull(comment), now()])
      }
      await refreshRating(tx, id)
      return one(tx, `${REVIEW_SELECT} where r.book_id = $1 and r.member_id = $2`, [id, member.id])
    })
    return c.json(reviewDto(review!, member))
  })

  app.delete('/api/reviews/:id', async (c) => {
    const actor = signedIn(c)
    const { db } = deps(c)
    const id = idParam(c.req.param('id'))
    await db.tx(async (tx) => {
      const r = await one(tx, 'select * from reviews where id = $1 for update', [id])
      if (!r) throw notFound('Review')
      if (!isStaff(actor) && r.member_id !== actor.id) throw forbidden('You can only delete your own review.')
      await tx.query('delete from reviews where id = $1', [id])
      await refreshRating(tx, r.book_id)
    })
    return c.body(null, 204)
  })
}

class NumberError extends Error {}

/** The uploaded file in the multipart field "file", or null when the request has none. */
export async function uploadedFile(req: Request): Promise<File | null> {
  const type = req.headers.get('content-type') ?? ''
  if (!type.toLowerCase().startsWith('multipart/form-data')) throw new ApiException(400, UNREADABLE)
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    throw new ApiException(400, UNREADABLE)
  }
  const file = form.get('file')
  if (file === null) throw new ApiException(400, UNREADABLE)
  return typeof file === 'string' ? null : file
}

class DryRun extends Error {
  constructor(readonly outcome: { imported: number; skipped: number; errors: string[] }) {
    super('dry run')
  }
}

export function quote(value: string | null | undefined): string {
  if (value === null || value === undefined) return ''
  let s = value
  // Guard against spreadsheet formula injection when the file is opened in Excel or Sheets.
  if (s !== '' && '=+-@\t\r'.includes(s[0])) s = "'" + s
  if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"'
  return s
}

/** Minimal RFC 4180 parser: quoted fields, doubled quotes and line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
        }
      } else {
        field += ch
      }
    } else if (ch === '"') {
      quoted = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      field = ''
      rows.push(row)
      row = []
    } else {
      field += ch
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows
}
