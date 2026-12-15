import { describe, expect, it } from 'vitest'
import { library, ok, TestLibrary } from './support'
import catalogue from '../catalog/gutenberg-books.json'
import { seedFreeBooks, type CatalogueEntry } from '../src/startup'
import { readUrlFor } from '../src/gutenberg'

describe('sign-in and access', () => {
  const lib = library()

  it('registers a member who sees their own profile', async () => {
    const m = await lib.newMember('Asha Verma')
    const me = ok(await lib.get('/auth/me', m.token))
    expect(me.fullName).toBe('Asha Verma')
    expect(me.role).toBe('MEMBER')
    expect(me.cardNumber).toMatch(/^LIB-/)
  })

  it('rejects a duplicate email', async () => {
    ok(await lib.post('/auth/register', null, { fullName: 'A', email: 'dup@test.local', password: 'password1' }), 201)
    const body = ok(await lib.post('/auth/register', null, { fullName: 'B', email: 'DUP@test.local', password: 'password1' }), 409)
    expect(body.message).toContain('already exists')
  })

  it('names the fields that are wrong', async () => {
    const body = ok(await lib.post('/auth/register', null, { fullName: '', email: 'not-an-email', password: 'short' }), 400)
    expect(Object.keys(body.fieldErrors).sort()).toEqual(['email', 'fullName', 'password'])
  })

  it('refuses a wrong password', async () => {
    ok(await lib.post('/auth/login', null, { email: 'admin@library.local', password: 'nope' }), 401)
  })

  it('keeps the catalogue public and lending private', async () => {
    ok(await lib.get('/books'))
    ok(await lib.get('/settings'))
    ok(await lib.get('/loans'), 401)
    ok(await lib.get('/books/export'), 401)
    ok(await lib.get('/loans', 'not-a-token'), 401)
  })

  it('keeps staff tools from members', async () => {
    const m = await lib.newMember('Kabir')
    ok(await lib.post('/books', m.token, { title: 'X', authors: 'Y' }), 403)
    ok(await lib.get('/dashboard', m.token), 403)
    ok(await lib.get('/users', m.token), 403)
    ok(await lib.put('/settings', m.token, {}), 403)
  })

  it('lets only admins create staff', async () => {
    const librarian = ok(await lib.post('/users', lib.admin, { fullName: 'Lib', email: 'lib@test.local', password: 'password1', role: 'LIBRARIAN' }), 201)
    const token = await lib.login('lib@test.local', 'password1')
    ok(await lib.post('/users', token, { fullName: 'Other', email: 'o@test.local', password: 'password1', role: 'ADMIN' }), 403)
    ok(await lib.post('/users', token, { fullName: 'Member', email: 'mm@test.local', password: 'password1' }), 201)
    ok(await lib.delete(`/users/${librarian.id}`, token), 403)
  })

  it('needs the current password to change it', async () => {
    const m = await lib.newMember('Meera')
    ok(await lib.post('/auth/me/password', m.token, { currentPassword: 'wrong', newPassword: 'newpassword' }), 400)
    ok(await lib.post('/auth/me/password', m.token, { currentPassword: 'password1', newPassword: 'newpassword' }), 204)
  })

  it('lets the admin change the lending rules', async () => {
    const s = ok(await lib.get('/settings'))
    const body = { ...s, libraryName: 'City Library', currency: 'USD', loanDays: 21, renewalDays: 7, maxRenewals: 1, maxActiveLoans: 3,
      finePerDay: 0.5, maxFinePerLoan: 10, lostItemFee: 25, holdPickupDays: 5 }
    ok(await lib.put('/settings', lib.admin, body))
    expect(ok(await lib.get('/settings')).libraryName).toBe('City Library')
    expect(ok(await lib.put('/settings', lib.admin, { ...body, currency: 'rupees' }), 400).fieldErrors).toHaveProperty('currency')
  })

  it('signs out a token for a deleted account', async () => {
    const m = await lib.newMember('Gone')
    ok(await lib.delete(`/users/${m.id}`, lib.admin), 204)
    expect(ok(await lib.get('/auth/me', m.token), 401).message).toBe('Please sign in again.')
  })

  it('answers the website from the allowed address only', async () => {
    const allowed = await lib.raw('/api/books', { headers: { Origin: 'http://localhost:5173' } })
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://localhost:5173')
    const other = await lib.raw('/api/books', { headers: { Origin: 'https://evil.example' } })
    expect(other.headers.get('access-control-allow-origin')).toBeNull()
  })
})

describe('a new library', () => {
  it('lets the first visitor create the admin, and every free book opens in the reader', async () => {
    const lib = await new TestLibrary().start({ seedFreeBooks: true }, false)
    try {
      expect(ok(await lib.get('/books?size=5')).totalElements).toBe(catalogue.length)
      const setup = ok(await lib.get('/auth/setup'))
      expect(setup).toEqual({ needsSetup: true, demoAccounts: false })
      const first = ok(await lib.get('/books?size=5')).content[0]
      expect(ok(await lib.get(`/books/${first.id}`)).readable).toBe(true)
      expect(ok(await lib.get(`/books/${first.id}`)).totalCopies).toBe(0)

      ok(await lib.post('/auth/setup', null, { fullName: 'Asha Rao', email: 'asha@example.com', password: 'short' }), 400)
      const done = ok(await lib.post('/auth/setup', null, { fullName: 'Asha Rao', email: 'asha@example.com', password: 'a-long-password', libraryName: 'City Library' }))
      expect(done.token).toBeTruthy()
      expect(done.user.role).toBe('ADMIN')
      expect(ok(await lib.get('/settings')).libraryName).toBe('City Library')

      ok(await lib.post('/auth/setup', null, { fullName: 'Someone Else', email: 'else@example.com', password: 'another-password' }), 409)
      expect(ok(await lib.get('/auth/setup')).needsSetup).toBe(false)
      ok(await lib.post('/auth/login', null, { email: 'asha@example.com', password: 'a-long-password' }))

      // A second start of the server adds nothing more.
      lib.app = (await import('../src/app')).createApp({ ...lib.deps })
      expect(ok(await lib.get('/books?size=5')).totalElements).toBe(catalogue.length)
    } finally {
      await lib.stop()
    }
  })
})

describe('a bigger free-book catalogue in a later version', () => {
  const entries = (catalogue as CatalogueEntry[]).slice(0, 6)
  const count = async (lib: TestLibrary) => Number((await lib.deps.db.query<{ n: number }>("select count(*) as n from books where publisher = 'Project Gutenberg'"))[0].n)

  it('adds only the new books, and books the staff removed stay removed', async () => {
    const lib = await new TestLibrary().start()
    try {
      const now = new Date()
      await seedFreeBooks(lib.deps.db, now, entries.slice(0, 3))
      expect(await count(lib)).toBe(3)
      await lib.deps.db.query('delete from books where read_url = $1', [readUrlFor(entries[1].gutenbergId)])
      await seedFreeBooks(lib.deps.db, now, entries)
      expect(await count(lib)).toBe(5)
      const urls = (await lib.deps.db.query<{ read_url: string }>('select read_url from books')).map((r) => r.read_url)
      expect(urls).not.toContain(readUrlFor(entries[1].gutenbergId))
      await seedFreeBooks(lib.deps.db, now, entries)
      expect(await count(lib)).toBe(5)
    } finally {
      await lib.stop()
    }
  })

  it('tops up a library set up before the list was kept, without doubling its books', async () => {
    const lib = await new TestLibrary().start()
    try {
      const now = new Date()
      await seedFreeBooks(lib.deps.db, now, entries.slice(0, 2))
      await lib.deps.db.query('delete from free_books_offered')
      await seedFreeBooks(lib.deps.db, now, entries.slice(0, 4))
      expect(await count(lib)).toBe(4)
    } finally {
      await lib.stop()
    }
  })

  it('leaves a library that started with its own books as it is', async () => {
    const lib = await new TestLibrary().start()
    try {
      await lib.newBook('Our Own Book', 'A. Writer', 'Fiction', 1)
      await seedFreeBooks(lib.deps.db, new Date(), entries)
      expect(await count(lib)).toBe(0)
      await seedFreeBooks(lib.deps.db, new Date(), entries)
      expect(await count(lib)).toBe(0)
    } finally {
      await lib.stop()
    }
  })
})
