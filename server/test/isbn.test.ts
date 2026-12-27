import { afterEach, describe, expect, it, vi } from 'vitest'
import { OpenLibraryClient, cleanIsbn, isbnForms, type BookMetadata } from '../src/metadata'
import { library, ok } from './support'

const DUNE: BookMetadata = {
  title: 'Dune',
  subtitle: null,
  authors: 'Frank Herbert',
  publisher: 'Ace',
  publishedDate: '1990',
  publishedYear: 1990,
  description: 'A desert planet.',
  language: 'English',
  pages: 535,
  coverUrl: 'https://covers.openlibrary.org/b/id/1-L.jpg',
  subjects: ['Science fiction'],
}

describe('ISBN numbers', () => {
  it('checks the check digit and matches the 10 and 13 digit forms', () => {
    expect(cleanIsbn('978-0-441-17271-9')).toBe('9780441172719')
    expect(cleanIsbn('0 441 17271 7')).toBe('0441172717')
    expect(cleanIsbn('080442957X')).toBe('080442957X')
    expect(cleanIsbn('9780441172718')).toBeNull()
    expect(cleanIsbn('12345')).toBeNull()
    expect(isbnForms('0441172717')).toEqual(['0441172717', '9780441172719'])
    expect(isbnForms('9780441172719')).toEqual(['9780441172719', '0441172717'])
    expect(isbnForms('9780804429573')).toEqual(['9780804429573', '080442957X'])
    expect(isbnForms('9791032305690')).toEqual(['9791032305690'])
  })
})

describe('ISBN lookup', () => {
  const lib = library()

  it('returns the details and any book already saved under either form of the ISBN', async () => {
    lib.metadata.records.set('9780441172719', DUNE)
    const found = ok(await lib.get('/isbn/978-0-441-17271-9', lib.admin))
    expect(found).toMatchObject({ isbn: '9780441172719', provider: 'Open Library', found: true, existing: null })
    expect(found.metadata).toEqual(DUNE)

    const saved = ok(await lib.post('/books', lib.admin, { title: 'Dune', authors: 'Frank Herbert', isbn: '0441172717' }), 201)
    const again = ok(await lib.get('/isbn/9780441172719', lib.admin))
    expect(again.existing).toEqual({ id: saved.id, title: 'Dune', authors: 'Frank Herbert' })
  })

  it('says when the provider has no record, and checks the ISBN first', async () => {
    const none = ok(await lib.get('/isbn/9780143127550', lib.admin))
    expect(none).toMatchObject({ found: false, metadata: null, existing: null })
    const bad = ok(await lib.get('/isbn/9780143127551', lib.admin), 400)
    expect(bad.fieldErrors.isbn).toBeTruthy()
    expect(lib.metadata.calls).toBe(1)
  })

  it('is for staff only', async () => {
    const m = await lib.newMember('Asha')
    ok(await lib.get('/isbn/9780441172719', m.token), 403)
    ok(await lib.get('/isbn/9780441172719', null), 401)
    expect(lib.metadata.calls).toBe(0)
  })

  it('reports a provider failure so the details can be typed in', async () => {
    lib.metadata.records.set('9780441172719', null)
    const res = ok(await lib.get('/isbn/9780441172719', lib.admin), 502)
    expect(res.message).toContain('type the details in')
  })

  it('keeps answers so the provider is asked once, and limits how often it is asked', async () => {
    lib.metadata.records.set('9780441172719', DUNE)
    for (let i = 0; i < 5; i++) ok(await lib.get('/isbn/9780441172719', lib.admin))
    expect(lib.metadata.calls).toBe(1)

    // Different ISBNs each reach the provider, up to the limit for one person in a minute.
    const isbns: string[] = []
    for (let n = 100000000; isbns.length < 25; n++) {
      const body = String(n)
      const sum = [...body].reduce((t, d, i) => t + Number(d) * (10 - i), 0)
      const check = (11 - (sum % 11)) % 11
      if (check < 10) isbns.push(body + check)
    }
    const statuses: number[] = []
    for (const isbn of isbns) statuses.push((await lib.get(`/isbn/${isbn}`, lib.admin)).status)
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0)
    expect(lib.metadata.calls).toBe(20)

    // A minute later it answers again.
    lib.now += 61_000
    ok(await lib.get(`/isbn/${isbns[24]}`, lib.admin))
  })

  it('refuses a second book with the same ISBN in its other form', async () => {
    ok(await lib.post('/books', lib.admin, { title: 'Dune', authors: 'Frank Herbert', isbn: '0441172717' }), 201)
    const res = ok(await lib.post('/books', lib.admin, { title: 'Dune again', authors: 'Frank Herbert', isbn: '978-0-441-17271-9' }), 409)
    expect(res.message).toContain('ISBN')
    const csv = 'isbn,title,authors\n9780441172719,Dune,Frank Herbert\n'
    const imported = ok(await lib.upload('/books/import', lib.admin, 'books.csv', csv))
    expect(imported.imported).toBe(0)
    expect(imported.skipped).toBe(1)
  })
})

describe('Open Library client', () => {
  afterEach(() => vi.unstubAllGlobals())

  const answer = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(status === 200 ? JSON.stringify(body) : null, { status, headers })

  it('reads the edition, its language and the work description, staying on openlibrary.org', async () => {
    const seen: string[] = []
    vi.stubGlobal('fetch', async (url: URL) => {
      seen.push(url.toString())
      if (url.pathname === '/api/books') {
        return answer({
          'ISBN:9780441172719': {
            title: 'Dune',
            authors: [{ name: 'Frank Herbert' }],
            publishers: [{ name: 'Ace Books' }],
            publish_date: 'September 1990',
            number_of_pages: 535,
            cover: { large: 'http://covers.openlibrary.org/b/id/1-L.jpg' },
            subjects: [{ name: 'Science fiction' }, { name: 'Deserts' }],
          },
        })
      }
      if (url.pathname === '/isbn/9780441172719.json') return answer(null, 302, { location: '/books/OL1M.json' })
      if (url.pathname === '/books/OL1M.json') return answer({ languages: [{ key: '/languages/eng' }], works: [{ key: '/works/OL2W' }] })
      if (url.pathname === '/works/OL2W.json') return answer({ description: { type: '/type/text', value: 'A desert planet.' } })
      return answer(null, 404)
    })
    const book = await new OpenLibraryClient().lookup('9780441172719')
    expect(book).toEqual({
      title: 'Dune',
      subtitle: null,
      authors: 'Frank Herbert',
      publisher: 'Ace Books',
      publishedDate: 'September 1990',
      publishedYear: 1990,
      description: 'A desert planet.',
      language: 'English',
      pages: 535,
      coverUrl: 'https://covers.openlibrary.org/b/id/1-L.jpg',
      subjects: ['Science fiction', 'Deserts'],
    })
    expect(seen.every((u) => u.startsWith('https://openlibrary.org/'))).toBe(true)
  })

  it('returns null for no record, keeps the first answer when extras fail, and never follows a redirect elsewhere', async () => {
    vi.stubGlobal('fetch', async () => answer({}))
    expect(await new OpenLibraryClient().lookup('9780441172719')).toBeNull()

    const seen: string[] = []
    vi.stubGlobal('fetch', async (url: URL) => {
      seen.push(url.toString())
      if (url.pathname === '/api/books') return answer({ 'ISBN:9780441172719': { title: 'Dune' } })
      return answer(null, 302, { location: 'https://example.com/steal' })
    })
    const book = await new OpenLibraryClient().lookup('9780441172719')
    expect(book?.title).toBe('Dune')
    expect(book?.language).toBeNull()
    expect(seen.some((u) => u.includes('example.com'))).toBe(false)
  })

  it('turns a failure or a busy answer into a message the librarian can act on', async () => {
    vi.stubGlobal('fetch', async () => answer(null, 500))
    await expect(new OpenLibraryClient().lookup('9780441172719')).rejects.toMatchObject({ status: 502 })
    vi.stubGlobal('fetch', async () => answer(null, 429))
    await expect(new OpenLibraryClient().lookup('9780441172719')).rejects.toMatchObject({ status: 503 })
  })
})
