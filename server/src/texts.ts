import { gunzipSync, gzipSync } from 'node:zlib'
import type { Deps } from './context'
import { count, one, type Row } from './db'
import { ApiException, conflict, forbidden, notFound } from './errors'
import { chapters, readUrlFor, textBody } from './gutenberg'
import { illustrationsFromHtml, type Illustration } from './illustrations'
import { gutenbergId, loadSettings } from './model'

export interface BookText {
  bookId: number
  title: string
  authors: string
  text: string
  chapters: { title: string; offset: number }[]
  sourceUrl: string
  /** Pictures from the HTML edition; the reader places them in the text. */
  illustrations: Illustration[]
}

const CACHE_SIZE = 24
/** Recently opened texts, so page turns don't unzip the same book again. */
const cache = new Map<string, BookText>()

function remember(key: string, value: BookText) {
  cache.delete(key)
  cache.set(key, value)
  while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!)
}

/** The whole text of a free book with its chapters, downloaded from Project Gutenberg the first time. */
export async function bookText(deps: Deps, bookId: number): Promise<BookText> {
  const { db } = deps
  const b = await one(db, 'select id, title, authors, read_url from books where id = $1', [bookId])
  if (!b) throw notFound('Book')
  const s = await loadSettings(db)
  if (!s.readerEnabled) throw forbidden('The library has turned off reading in the app.')
  const gid = gutenbergId(b.read_url)
  if (gid === null) throw new ApiException(404, 'This book has no free edition to read in the app.')
  // The key changes with the book's details, so an edited book is never served from an old copy.
  const key = JSON.stringify([bookId, b.title, b.authors, b.read_url])
  const hit = cache.get(key)
  if (hit) {
    remember(key, hit)
    return hit
  }
  const stored = await one(db, 'select content, source_url, illustrations from book_texts where book_id = $1', [bookId])
  let body: string
  let source: string
  let pictures = (stored?.illustrations ?? null) as Illustration[] | null
  if (stored) {
    body = gunzipSync(Buffer.from(stored.content)).toString('utf8')
    source = stored.source_url
  } else {
    const raw = await deps.gutenberg.fetchText(gid)
    if (raw === null) throw new ApiException(404, 'Project Gutenberg has no plain-text edition of this book.')
    body = textBody(raw)
    source = readUrlFor(gid)
    // Someone else may open the same book at the same moment and save it first; that's fine.
    await db.query(
      `insert into book_texts (book_id, content, chars, source_url, fetched_at) values ($1, $2, $3, $4, $5)
       on conflict (book_id) do nothing`,
      [bookId, gzipSync(Buffer.from(body, 'utf8')), body.length, source, deps.now()])
  }
  if (pictures === null) {
    pictures = await lookUpIllustrations(deps, gid)
    if (pictures !== null) {
      await db.query('update book_texts set illustrations = $1::jsonb where book_id = $2', [JSON.stringify(pictures), bookId])
    }
  }
  const value: BookText = {
    bookId, title: b.title, authors: b.authors, text: body, chapters: chapters(body), sourceUrl: source, illustrations: pictures ?? [],
  }
  // A book whose pictures couldn't be looked up just now is looked up again on the next read.
  if (pictures !== null) remember(key, value)
  return value
}

/** The pictures of a book's HTML edition: none when it has no such edition, null when Project Gutenberg didn't answer. */
async function lookUpIllustrations(deps: Deps, gid: number): Promise<Illustration[] | null> {
  try {
    const html = await deps.gutenberg.fetchHtml(gid)
    return html === null ? [] : illustrationsFromHtml(html, gid)
  } catch {
    return null
  }
}

// ---- storing texts ahead of time ----

/** A job with no progress for this long has stopped (its function run ended); the next housekeeping run carries on. */
const STALE_MS = 2 * 60_000
/** How long one run works before leaving the rest to the next run. Neon keeps background work up to 15 minutes. */
const RUN_MS = 12 * 60_000
const PAUSE_MS = 1500

export async function textStatus(deps: Deps) {
  const { db } = deps
  const job = await one(db, 'select * from text_jobs where id = 1')
  const pending = (job?.pending ?? []) as unknown[]
  return {
    freeBooks: await count(db, "select count(*) as n from books where read_url like 'https://www.gutenberg.org/ebooks/%'"),
    stored: await count(db, 'select count(*) as n from book_texts'),
    running: Boolean(job?.running) || pending.length > 0,
    queued: job?.queued ?? 0,
    done: job?.done ?? 0,
    failed: job?.failed ?? 0,
    lastError: job?.last_error ?? null,
  }
}

function isStale(job: Row, now: Date) {
  return now.getTime() - new Date(job.updated_at as string | Date).getTime() > STALE_MS
}

/** Queues the texts of up to `limit` free books for download, one at a time, in the background. */
export async function storeTexts(deps: Deps, limit: number) {
  const { db, now } = deps
  const started = await db.tx(async (tx) => {
    const job = (await one(tx, 'select * from text_jobs where id = 1 for update'))!
    const busy = job.running || (job.pending as unknown[]).length > 0
    if (busy && !isStale(job, now())) throw conflict('Books are already being downloaded. Wait for that to finish.')
    const ids = (await tx.query<{ id: number }>(
      `select b.id from books b where b.read_url like 'https://www.gutenberg.org/ebooks/%'
         and not exists (select 1 from book_texts t where t.book_id = b.id)
       order by b.loan_count desc, b.rating_count desc, b.id limit $1`, [limit])).map((r) => r.id)
    await tx.query(
      'update text_jobs set running = false, queued = $1, done = 0, failed = 0, last_error = null, pending = $2::bigint[], updated_at = $3 where id = 1',
      [ids.length, ids, now()])
    return ids.length > 0
  })
  if (started) deps.defer(workThroughTexts(deps))
  return textStatus(deps)
}

/** Carries on a download job that stopped part way, as when a function run ended. Called by housekeeping. */
export async function resumeTexts(deps: Deps): Promise<boolean> {
  const job = await one(deps.db, 'select pending, running, updated_at from text_jobs where id = 1')
  if (!job || (job.pending as unknown[]).length === 0 || !isStale(job, deps.now())) return false
  deps.defer(workThroughTexts(deps))
  return true
}

/** Downloads queued texts one at a time, gently, until the queue is empty or this run's time is up. */
export async function workThroughTexts(deps: Deps, pauseMs = PAUSE_MS) {
  const { db, now } = deps
  const deadline = now().getTime() + RUN_MS
  try {
    while (now().getTime() < deadline) {
      const next = await db.tx(async (tx) => {
        const job = (await one(tx, 'select pending from text_jobs where id = 1 for update'))!
        const pending = (job.pending as (number | string)[]).map(Number)
        if (pending.length === 0) {
          await tx.query('update text_jobs set running = false, updated_at = $1 where id = 1', [now()])
          return null
        }
        await tx.query('update text_jobs set running = true, pending = $1::bigint[], updated_at = $2 where id = 1', [pending.slice(1), now()])
        return pending[0]
      })
      if (next === null) return
      try {
        await bookText(deps, next)
        await db.query('update text_jobs set done = done + 1, updated_at = $1 where id = 1', [now()])
      } catch (e) {
        await db.query('update text_jobs set failed = failed + 1, last_error = $1, updated_at = $2 where id = 1',
          [String((e as Error).message ?? e).slice(0, 500), now()])
      }
      if (pauseMs > 0) await new Promise((r) => setTimeout(r, pauseMs)) // be gentle with Project Gutenberg
    }
    // Time is up; the rest waits for the next housekeeping run.
    await db.query('update text_jobs set running = false where id = 1')
  } catch (e) {
    console.error('Storing book texts stopped:', e)
  }
}

/** Forgets the texts kept in memory, so the next read comes from the database. */
export function clearTextCache() {
  cache.clear()
}
