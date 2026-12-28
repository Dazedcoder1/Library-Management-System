import type { Hono } from 'hono'
import { one, type Row } from '../db'
import { ApiException, conflict, notFound } from '../errors'
import type { AppEnv } from '../http'
import { deps, readJson, staff } from '../http'
import { alertStaff, loadSettings, page, record, releaseCopy, unreadyHoldOnCopy } from '../model'
import { Check, blankToNull, clamp, idParam, intParam } from '../validate'
import { COPY_CONDITIONS, COPY_STATUSES, quote } from './books'

const UNREADABLE = "The request couldn't be read. Please check the values and try again."
/** The statuses a bulk change may set. Lending, returns and holds keep their own workflows. */
const BULK_STATUSES = ['AVAILABLE', 'DAMAGED', 'WITHDRAWN'] as const
const MAX_BULK = 200

const SORTS: Record<string, string> = {
  barcode: 'c.barcode, c.id',
  title: 'lower(b.title), c.id',
  shelf: "coalesce(c.shelf_location, '~'), lower(b.title), c.id",
  newest: 'c.acquired_at desc, c.id desc',
  oldest: 'c.acquired_at, c.id',
  status: 'c.status, lower(b.title), c.id',
}

const INVENTORY_SELECT = `
  select c.*, b.title, b.authors, b.isbn, b.genre,
    (select l.due_at from loans l where l.copy_id = c.id and l.status = 'ACTIVE' order by l.id limit 1) as loan_due_at,
    (select count(*) from loans l where l.copy_id = c.id) as loan_count
  from copies c join books b on b.id = c.book_id`

export function inventoryCopyDto(r: Row) {
  return {
    id: r.id,
    barcode: r.barcode,
    status: r.status,
    condition: r.condition ?? 'GOOD',
    shelfLocation: r.shelf_location,
    acquiredAt: r.acquired_at,
    dueAt: r.status === 'ON_LOAN' ? (r.loan_due_at ?? null) : null,
    bookId: r.book_id,
    bookTitle: r.title,
    bookAuthors: r.authors,
    isbn: r.isbn ?? null,
    genre: r.genre ?? null,
    loanCount: Number(r.loan_count ?? 0),
  }
}

/** Reads the copy filters shared by the list and the export, as SQL conditions with their parameters. */
function copyFilters(q: Record<string, string>) {
  const where: string[] = []
  const params: unknown[] = []
  const add = (v: unknown) => {
    params.push(v)
    return `$${params.length}`
  }
  const text = q.q?.trim().toLowerCase()
  if (text) {
    for (const word of text.split(/\s+/).slice(0, 8)) {
      const p = add(`%${word}%`)
      where.push(`(lower(c.barcode) like ${p} or lower(b.title) like ${p} or lower(b.authors) like ${p} or lower(coalesce(b.isbn, '')) like ${p})`)
    }
  }
  if (q.status) {
    if (!COPY_STATUSES.includes(q.status)) throw new ApiException(400, UNREADABLE)
    where.push(`c.status = ${add(q.status)}`)
  }
  if (q.condition) {
    if (!(COPY_CONDITIONS as readonly string[]).includes(q.condition)) throw new ApiException(400, UNREADABLE)
    where.push(`c.condition = ${add(q.condition)}`)
  }
  if (q.shelf?.trim()) where.push(`lower(coalesce(c.shelf_location, '')) like ${add(`%${q.shelf.trim().toLowerCase()}%`)}`)
  if (q.genre?.trim()) where.push(`lower(coalesce(b.genre, '')) = ${add(q.genre.trim().toLowerCase())}`)
  return { sql: where.length ? `where ${where.join(' and ')}` : '', params }
}

/** Reads the ids for a bulk change: a list of whole numbers, at most MAX_BULK, without repeats. */
function readIds(v: Check): number[] {
  const raw = v.body.ids
  if (!Array.isArray(raw) || raw.some((x) => typeof x !== 'number' || !Number.isInteger(x) || x < 1)) throw new ApiException(400, UNREADABLE)
  const ids = [...new Set(raw as number[])]
  if (ids.length === 0) v.fail('ids', 'Choose at least one copy')
  if (ids.length > MAX_BULK) v.fail('ids', `Change at most ${MAX_BULK} copies at once`)
  return ids
}

export function inventoryRoutes(app: Hono<AppEnv>) {
  /** Titles and physical copies counted apart, with copies split by status. */
  app.get('/api/inventory/summary', async (c) => {
    staff(c)
    const { db } = deps(c)
    const titles = await one(db, 'select count(*) as n from books')
    const rows = await db.query<{ status: string; n: number }>('select status, count(*) as n from copies group by status')
    const conditions = await db.query<{ condition: string; n: number }>(
      "select condition, count(*) as n from copies where status not in ('LOST', 'WITHDRAWN') group by condition",
    )
    const byStatus = Object.fromEntries(COPY_STATUSES.map((s) => [s, 0])) as Record<string, number>
    for (const r of rows) byStatus[r.status] = Number(r.n)
    const byCondition = Object.fromEntries(COPY_CONDITIONS.map((s) => [s, 0])) as Record<string, number>
    for (const r of conditions) byCondition[r.condition] = Number(r.n)
    return c.json({
      titles: Number(titles?.n ?? 0),
      copies: Object.values(byStatus).reduce((a, b) => a + b, 0),
      byStatus,
      byCondition,
    })
  })

  /** Every physical copy, searched, filtered, sorted and paged on the server. */
  app.get('/api/copies', async (c) => {
    staff(c)
    const { db } = deps(c)
    const q = c.req.query()
    const { sql, params } = copyFilters(q)
    const order = SORTS[q.sort ?? 'title']
    if (!order) throw new ApiException(400, UNREADABLE)
    const size = clamp(intParam(q.size, 20))
    const pageNo = Math.max(0, intParam(q.page, 0))
    const total = await one(db, `select count(*) as n from copies c join books b on b.id = c.book_id ${sql}`, params)
    const rows = await db.query(`${INVENTORY_SELECT} ${sql} order by ${order} limit ${size} offset ${pageNo * size}`, params)
    return c.json(page(rows.map(inventoryCopyDto), pageNo, size, Number(total?.n ?? 0)))
  })

  /** The copies that match the same filters, as a spreadsheet. */
  app.get('/api/copies/export', async (c) => {
    staff(c)
    const { db } = deps(c)
    const q = c.req.query()
    const { sql, params } = copyFilters(q)
    const rows = await db.query(`${INVENTORY_SELECT} ${sql} order by lower(b.title), c.barcode`, params)
    const header = ['barcode', 'title', 'authors', 'isbn', 'genre', 'status', 'condition', 'shelfLocation', 'acquiredAt', 'timesLent']
    let out = header.join(',') + '\r\n'
    for (const r of rows) {
      const acquired = r.acquired_at instanceof Date ? r.acquired_at.toISOString() : String(r.acquired_at ?? '')
      const cells = [r.barcode, r.title, r.authors, r.isbn, r.genre, r.status, r.condition, r.shelf_location, acquired, String(Number(r.loan_count))]
      out += cells.map((v) => quote(v as string | null)).join(',') + '\r\n'
    }
    return c.body('\ufeff' + out, 200, {
      'Content-Type': 'text/csv;charset=UTF-8',
      'Content-Disposition': 'attachment; filename="copies.csv"',
    })
  })

  /** One copy's lending history, newest first. */
  app.get('/api/copies/:id{[0-9]+}/loans', async (c) => {
    staff(c)
    const { db } = deps(c)
    const id = idParam(c.req.param('id'))
    if (!(await one(db, 'select id from copies where id = $1', [id]))) throw notFound('Copy')
    const rows = await db.query(
      `select l.*, u.card_number, u.full_name from loans l join users u on u.id = l.member_id
       where l.copy_id = $1 order by l.checked_out_at desc, l.id desc limit 100`,
      [id],
    )
    return c.json(
      rows.map((r) => ({
        id: r.id,
        memberId: r.member_id,
        memberName: r.full_name,
        memberCard: r.card_number,
        checkedOutAt: r.checked_out_at,
        dueAt: r.due_at,
        returnedAt: r.returned_at ?? null,
        status: r.status,
        returnCondition: r.return_condition ?? null,
      })),
    )
  })

  /**
   * One change to many copies: a shelf, a condition or a status. Every copy is checked first; if any can't take the
   * change (one on loan can't be made available or withdrawn), nothing changes and the answer names them.
   */
  app.post('/api/copies/bulk', async (c) => {
    const actor = staff(c)
    const { db, now } = deps(c)
    const v = new Check(await readJson(c))
    const ids = readIds(v)
    const shelf = v.str('shelfLocation', { max: 60 })
    const clearShelf = v.bool('clearShelf') === true
    const condition = v.oneOf('condition', COPY_CONDITIONS)
    const status = v.oneOf('status', BULK_STATUSES)
    if (shelf === null && !clearShelf && condition === null && status === null) v.fail('ids', 'Choose a change to make')
    v.done()

    const updated = await db.tx(async (tx) => {
      const copies = await tx.query<{ id: number; barcode: string; status: string; book_id: number }>(
        'select id, barcode, status, book_id from copies where id = any($1::bigint[]) order by id for update',
        [ids],
      )
      if (copies.length !== ids.length) throw notFound('Copy')
      if (status !== null) {
        const onLoan = copies.filter((cp) => cp.status === 'ON_LOAN')
        if (onLoan.length > 0) {
          const names = onLoan
            .slice(0, 5)
            .map((cp) => cp.barcode)
            .join(', ')
          throw conflict(
            `${onLoan.length === 1 ? 'Copy' : 'Copies'} ${names}${onLoan.length > 5 ? ' and more' : ''} ${onLoan.length === 1 ? 'is' : 'are'} on loan. Return ${onLoan.length === 1 ? 'it' : 'them'} first, or leave ${onLoan.length === 1 ? 'it' : 'them'} out of the selection.`,
          )
        }
      }
      const settings = status === 'AVAILABLE' ? await loadSettings(tx) : null
      const damaged: string[] = []
      for (const cp of copies) {
        if (status !== null && status !== cp.status) {
          if (cp.status === 'ON_HOLD_SHELF') await unreadyHoldOnCopy(tx, cp.id)
          await tx.query('update copies set status = $2 where id = $1', [cp.id, status])
          if (status === 'AVAILABLE') await releaseCopy(tx, cp.id, settings!, now())
          if (status === 'DAMAGED') damaged.push(cp.barcode)
        }
      }
      if (damaged.length > 0) {
        const at = now()
        await alertStaff(tx, 'STAFF_DAMAGED', damaged.length === 1 ? `Copy ${damaged[0]} marked damaged` : `${damaged.length} copies marked damaged`,
          `${damaged.slice(0, 5).join(', ')}${damaged.length > 5 ? ' and more' : ''} ${damaged.length === 1 ? 'was' : 'were'} taken off the shelf.`,
          '/copies?status=DAMAGED', `damaged:bulk:${damaged[0]}:${at.getTime()}`, at, actor.id)
      }
      if (shelf !== null || clearShelf) {
        await tx.query('update copies set shelf_location = $2 where id = any($1::bigint[])', [ids, clearShelf ? null : blankToNull(shelf)])
      }
      if (condition !== null) await tx.query('update copies set condition = $2 where id = any($1::bigint[])', [ids, condition])
      const parts = [
        status !== null && `marked as ${status.toLowerCase()}`,
        (shelf !== null || clearShelf) && (clearShelf ? 'shelf cleared' : `moved to shelf ${blankToNull(shelf)}`),
        condition !== null && `noted as in ${condition.toLowerCase()} condition`,
      ].filter(Boolean)
      await record(tx, actor, 'COPIES_UPDATED', `updated ${copies.length} ${copies.length === 1 ? 'copy' : 'copies'}: ${parts.join(', ')}`, now())
      return copies.length
    })
    return c.json({ updated })
  })
}
