import type { Hono } from 'hono'
import type { Db } from '../db'
import { ApiException } from '../errors'
import type { AppEnv } from '../http'
import { deps, readJson, signedIn } from '../http'
import { BOOK_SELECT, bookSummary } from '../model'

export interface CatalogueSearch {
  /** Words to look for in titles, authors, subjects and tags. */
  query?: string
  genre?: string
  /** Only books members can read in the site for free. */
  freeOnly?: boolean
  limit?: number
}

/**
 * The librarian's tool: a search of this library's own catalogue. Any word may match, and books that match
 * more words come first, so a loose question still finds something.
 */
export async function searchCatalogue(db: Db, s: CatalogueSearch) {
  const params: unknown[] = []
  const add = (v: unknown) => {
    params.push(v)
    return `$${params.length}`
  }
  const words = (s.query ?? '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2)
    .slice(0, 8)
  const parts = words.map((w) => {
    const p = add(`%${w}%`)
    return [
      `case when lower(y.title) like ${p} then 3 else 0 end`,
      `case when lower(y.authors) like ${p} then 3 else 0 end`,
      `case when lower(coalesce(y.tags, '')) like ${p} or lower(coalesce(y.subtitle, '')) like ${p} then 1 else 0 end`,
      `case when lower(coalesce(y.genre, '')) like ${p} then 1 else 0 end`,
    ].join(' + ')
  })
  const score = parts.length ? parts.join(' + ') : '0'
  const where: string[] = []
  if (s.genre?.trim()) where.push(`lower(b.genre) = ${add(s.genre.trim().toLowerCase())}`)
  if (s.freeOnly) where.push("b.read_url like 'https://www.gutenberg.org/%'")
  const limit = Math.min(Math.max(Math.trunc(s.limit ?? 8), 1), 20)
  const filter = where.length ? ` where ${where.join(' and ')}` : ''
  const rows = await db.query(
    `select z.* from (select y.*, (${score}) as score from (${BOOK_SELECT}${filter}) y) z
     ${parts.length ? 'where z.score > 0' : ''} order by z.score desc, z.loan_count desc, z.rating_avg desc, z.id limit ${limit}`,
    params,
  )
  return rows.map(bookSummary)
}

export function librarianRoutes(app: Hono<AppEnv>) {
  app.get('/api/librarian', (c) => {
    const { librarian } = deps(c).config
    return c.json({ enabled: !!librarian, dailyLimit: librarian?.dailyLimit ?? null })
  })

  app.post('/api/librarian', async (c) => {
    signedIn(c)
    await readJson(c)
    // Answering needs the official Anthropic SDK in this server, which waits on the owner's go-ahead.
    throw new ApiException(503, "The AI librarian isn't switched on for this library yet.")
  })
}
