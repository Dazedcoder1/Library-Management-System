import type { Hono } from 'hono'
import type { Row } from '../db'
import { one } from '../db'
import { notFound } from '../errors'
import type { AppEnv } from '../http'
import { deps, readJson, signedIn } from '../http'
import { Check, idParam } from '../validate'

export const HIGHLIGHT_COLORS = ['yellow', 'green', 'blue', 'pink'] as const

function highlightDto(r: Row) {
  return {
    id: r.id,
    bookId: r.book_id,
    title: r.title,
    authors: r.authors,
    startBlock: r.start_block,
    startChar: r.start_char,
    endBlock: r.end_block,
    endChar: r.end_char,
    quote: r.quote,
    note: r.note,
    color: r.color,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

const SELECT = 'select h.*, b.title, b.authors from highlights h join books b on b.id = h.book_id'

/** Highlights and notes: each reader's own marked lines, kept with their account. */
export function highlightRoutes(app: Hono<AppEnv>) {
  app.get('/api/me/highlights', async (c) => {
    const user = signedIn(c)
    const book = c.req.query('bookId')
    const rows = book
      ? await deps(c).db.query(`${SELECT} where h.user_id = $1 and h.book_id = $2 order by h.start_block, h.start_char, h.id`, [user.id, idParam(book)])
      : await deps(c).db.query(`${SELECT} where h.user_id = $1 order by h.created_at desc, h.id desc limit 500`, [user.id])
    return c.json(rows.map(highlightDto))
  })

  app.post('/api/me/highlights', async (c) => {
    const user = signedIn(c)
    const { db, now } = deps(c)
    const v = new Check(await readJson(c))
    const bookId = v.int('bookId', { required: 'must not be null', min: 1 })
    const pos = { required: 'must not be null', min: 0 }
    const startBlock = v.int('startBlock', pos)
    const startChar = v.int('startChar', pos)
    const endBlock = v.int('endBlock', pos)
    const endChar = v.int('endChar', pos)
    const quote = v.str('quote', { required: 'Select some text to highlight', max: 5000, maxMsg: 'Highlight at most 5000 characters' })
    const note = v.str('note', { max: 5000, maxMsg: 'Use at most 5000 characters' })
    const color = v.str('color') ?? 'yellow'
    if (!(HIGHLIGHT_COLORS as readonly string[]).includes(color)) v.fail('color', 'Pick yellow, green, blue or pink')
    if (startBlock !== null && endBlock !== null && startChar !== null && endChar !== null && (endBlock < startBlock || (endBlock === startBlock && endChar <= startChar))) {
      v.fail('endChar', 'The end must come after the start')
    }
    v.done()
    if (!(await one(db, 'select id from books where id = $1', [bookId]))) throw notFound('Book')
    const at = now()
    const [row] = await db.query<{ id: number }>(
      `insert into highlights (user_id, book_id, start_block, start_char, end_block, end_char, quote, note, color, created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) returning id`,
      [user.id, bookId, startBlock, startChar, endBlock, endChar, quote!.trim(), note?.trim() || null, color, at])
    return c.json(highlightDto((await one(db, `${SELECT} where h.id = $1`, [row.id]))!), 201)
  })

  app.patch('/api/me/highlights/:id', async (c) => {
    const user = signedIn(c)
    const { db, now } = deps(c)
    const id = idParam(c.req.param('id'))
    const v = new Check(await readJson(c))
    const note = v.str('note', { max: 5000, maxMsg: 'Use at most 5000 characters' })
    const color = v.str('color')
    if (color !== null && !(HIGHLIGHT_COLORS as readonly string[]).includes(color)) v.fail('color', 'Pick yellow, green, blue or pink')
    v.done()
    const sets: string[] = ['updated_at = $3']
    const params: unknown[] = [id, user.id, now()]
    if ('note' in v.body) sets.push(`note = $${params.push(note?.trim() || null)}`)
    if (color !== null) sets.push(`color = $${params.push(color)}`)
    const done = await db.query(`update highlights set ${sets.join(', ')} where id = $1 and user_id = $2 returning id`, params)
    if (!done.length) throw notFound('Highlight')
    return c.json(highlightDto((await one(db, `${SELECT} where h.id = $1`, [id]))!))
  })

  app.delete('/api/me/highlights/:id', async (c) => {
    const user = signedIn(c)
    await deps(c).db.query('delete from highlights where id = $1 and user_id = $2', [idParam(c.req.param('id')), user.id])
    return c.body(null, 204)
  })
}
