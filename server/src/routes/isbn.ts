import type { Hono } from 'hono'
import { one } from '../db'
import { ApiException } from '../errors'
import type { AppEnv } from '../http'
import { deps, staff } from '../http'
import { OpenLibraryClient, cleanIsbn, isbnForms, type BookMetadata, type MetadataClient } from '../metadata'

/** How long an answer is kept, so the same ISBN isn't asked twice. A "no record" answer is kept for less time. */
const FOUND_TTL_MS = 24 * 60 * 60 * 1000
const MISSING_TTL_MS = 60 * 60 * 1000
const MAX_CACHED = 500
/** Lookups that reach the provider, per person and for the whole server, in any minute. */
const PER_PERSON_PER_MINUTE = 20
const PER_SERVER_PER_MINUTE = 60
const MINUTE = 60_000

export function isbnRoutes(app: Hono<AppEnv>) {
  const cache = new Map<string, { at: number; value: BookMetadata | null }>()
  const pending = new Map<string, Promise<BookMetadata | null>>()
  const calls: { at: number; user: number }[] = []
  const fallback = new OpenLibraryClient()

  /** Looks up one ISBN, at most once at a time, from the cache when it can. */
  async function lookup(isbn: string, userId: number, now: number, client: MetadataClient) {
    const hit = cache.get(isbn)
    if (hit && now - hit.at < (hit.value ? FOUND_TTL_MS : MISSING_TTL_MS)) return hit.value
    const running = pending.get(isbn)
    if (running) return running

    while (calls.length && now - calls[0].at >= MINUTE) calls.shift()
    if (calls.length >= PER_SERVER_PER_MINUTE || calls.filter((c) => c.user === userId).length >= PER_PERSON_PER_MINUTE) {
      throw new ApiException(429, 'Too many ISBN lookups in the last minute. Wait a moment, or type the details in.')
    }
    calls.push({ at: now, user: userId })

    const work = client.lookup(isbn).then((value) => {
      cache.delete(isbn)
      cache.set(isbn, { at: now, value })
      while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!)
      return value
    })
    pending.set(isbn, work)
    try {
      return await work
    } finally {
      pending.delete(isbn)
    }
  }

  /**
   * Book details for an ISBN from the library's metadata provider, with any book already saved under that ISBN (in either
   * form). Nothing is saved: the librarian checks the details and saves the book through the usual book endpoints.
   */
  app.get('/api/isbn/:isbn', async (c) => {
    const user = staff(c)
    const isbn = cleanIsbn(decodeURIComponent(c.req.param('isbn')))
    if (!isbn) {
      throw new ApiException(400, "That isn't a valid ISBN. Check the 10 or 13 digits, including the last one.", {
        isbn: 'Check the digits: this ISBN-10 or ISBN-13 has the wrong check digit or length',
      })
    }
    const d = deps(c)
    const forms = isbnForms(isbn)
    const existing = await one(
      d.db,
      `select id, title, authors from books where isbn in (${forms.map((_, i) => `$${i + 1}`).join(', ')}) order by id limit 1`,
      forms,
    )
    const client = d.metadata ?? fallback
    const metadata = await lookup(isbn, user.id, d.now().getTime(), client)
    return c.json({
      isbn,
      provider: client.name,
      found: metadata !== null,
      metadata,
      existing: existing ? { id: existing.id, title: existing.title, authors: existing.authors } : null,
    })
  })
}
