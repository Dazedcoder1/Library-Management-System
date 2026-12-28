import { describe, expect, it } from 'vitest'
import { library, ok } from './support'

describe('database indexes', () => {
  const lib = library()

  it('has the indexes the reports, overview and scheduled job read by', async () => {
    ok(await lib.get('/dashboard', lib.admin))
    const rows = await lib.deps.db.query<{ indexname: string }>("select indexname from pg_indexes where schemaname = 'public'")
    const names = new Set(rows.map((r) => r.indexname))
    for (const name of [
      'idx_loans_checked_out',
      'idx_loans_returned',
      'idx_loan_renewals_at',
      'idx_holds_status_expires',
      'idx_users_role_created',
      'idx_fines_created',
      'idx_fines_resolved',
      'idx_activities_entity',
    ]) {
      expect(names.has(name), name).toBe(true)
    }
    // Text search indexes come with pg_trgm. Where the database has no pg_trgm, search still works without them.
    const trgm = await lib.deps.db.query("select 1 from pg_extension where extname = 'pg_trgm'")
    expect(names.has('idx_books_title_trgm')).toBe(trgm.length > 0)
    const book = await lib.newBook('The Left Hand of Darkness', 'Ursula K. Le Guin', 'Science Fiction', 1)
    expect(ok(await lib.get('/books?q=hand of dark')).content.map((b: { id: number }) => b.id)).toContain(book.id)
  })
})
