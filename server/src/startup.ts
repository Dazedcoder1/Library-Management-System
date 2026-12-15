import { randomBytes } from 'node:crypto'
import type { Deps } from './context'
import type { Db } from './db'
import { count, one } from './db'
import { migrate } from './migrations'
import { readUrlFor } from './gutenberg'
import catalogue from '../catalog/gutenberg-books.json'

interface CatalogueEntry {
  gutenbergId: number
  title: string
  subtitle: string | null
  authors: string
  genre: string | null
  tags: string[] | null
  description: string | null
  coverUrl: string | null
}

const ready = new WeakMap<Deps, Promise<{ secret: string }>>()

/**
 * Gets the database ready once per running copy of the server: brings the schema up to date, makes the
 * token key, and fills an empty library with the free books.
 */
export function prepare(deps: Deps): Promise<{ secret: string }> {
  let p = ready.get(deps)
  if (!p) {
    p = (async () => {
      await migrate(deps.db)
      const secret = deps.config.jwtSecret ?? (await storedSecret(deps.db, deps.now()))
      if (deps.config.seedFreeBooks) await seedFreeBooks(deps.db, deps.now())
      return { secret }
    })()
    // A failed start is tried again on the next request.
    p.catch(() => ready.delete(deps))
    ready.set(deps, p)
  }
  return p
}

/** A random key kept in the database, so there is no secret to set by hand. */
async function storedSecret(db: Db, now: Date): Promise<string> {
  await db.query('insert into app_secrets (name, value, created_at) values ($1, $2, $3) on conflict (name) do nothing',
    ['jwt', randomBytes(48).toString('base64url'), now])
  const row = await one<{ value: string }>(db, "select value from app_secrets where name = 'jwt'")
  return row!.value
}

/**
 * Starts a real library with the bundled free Project Gutenberg books as online editions: no paper copies, no
 * sample members or loans. It happens once; a library whose staff later remove the books stays as they left it.
 */
export async function seedFreeBooks(db: Db, now: Date) {
  await db.tx(async (t) => {
    await t.query('select pg_advisory_xact_lock(4711002)')
    if (await one(t, "select 1 from app_secrets where name = 'free_books_added'")) return
    if ((await count(t, 'select count(*) as n from books')) === 0) {
      const entries = catalogue as CatalogueEntry[]
      for (let i = 0; i < entries.length; i += 250) {
        const batch = entries.slice(i, i + 250)
        const col = <K extends keyof CatalogueEntry>(k: K) => batch.map((e) => e[k] ?? null)
        await t.query(
          `insert into books (title, subtitle, authors, publisher, genre, language, description, cover_url, tags, read_url, created_at, updated_at)
           select title, subtitle, authors, 'Project Gutenberg', genre, 'English', description, cover_url, tags, read_url, $9, $9
           from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[])
             as x(title, subtitle, authors, genre, description, cover_url, tags, read_url)`,
          [
            col('title').map((s) => String(s).slice(0, 255)),
            col('subtitle').map((s) => (s === null ? null : String(s).slice(0, 255))),
            col('authors').map((s) => String(s).slice(0, 500)),
            col('genre'),
            col('description').map((s) => (s === null ? null : String(s).slice(0, 4000))),
            col('coverUrl'),
            batch.map((e) => tagsOf(e.tags)),
            batch.map((e) => readUrlFor(e.gutenbergId)),
            now,
          ],
        )
      }
      console.log(`Added ${entries.length} free books to read online.`)
    }
    await t.query("insert into app_secrets (name, value, created_at) values ('free_books_added', 'yes', $1)", [now])
  })
}

function tagsOf(tags: string[] | null): string | null {
  if (!tags) return null
  const joined = [...new Set(tags.map((t) => t.trim()).filter((t) => t !== ''))].join(';')
  return joined === '' ? null : joined.slice(0, 500)
}
