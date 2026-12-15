import { describe, expect, it } from 'vitest'
import { parseCsv, quote } from '../src/routes/books'
import { library, ok } from './support'

describe('the catalogue', () => {
  const lib = library()

  it('searches, filters and sorts', async () => {
    await lib.newBook('Dune', 'Frank Herbert', 'Science Fiction', 1)
    await lib.newBook('The Martian', 'Andy Weir', 'Science Fiction', 0)
    await lib.newBook('Pride and Prejudice', 'Jane Austen', 'Classics', 2)

    expect(ok(await lib.get('/books?q=weir')).totalElements).toBe(1)
    expect(ok(await lib.get('/books?q=frank%20dune')).totalElements).toBe(1)
    expect(ok(await lib.get('/books?genre=science%20fiction')).totalElements).toBe(2)
    expect(ok(await lib.get('/books?genre=Science%20Fiction&available=true')).content[0].title).toBe('Dune')
    expect(ok(await lib.get('/books?sort=title')).content[0].title).toBe('Dune')
    for (const sort of ['newest', 'popular', 'rating', 'recent']) ok(await lib.get(`/books?sort=${sort}&page=0&size=2`))

    const genres = ok(await lib.get('/books/genres'))
    expect(genres[0]).toEqual({ genre: 'Science Fiction', count: 2 })
    ok(await lib.get('/books/999999'), 404)
    ok(await lib.get('/books/not-a-number'), 404)
  })

  it('rejects a duplicate ISBN', async () => {
    ok(await lib.post('/books', lib.admin, { title: 'A', authors: 'B', isbn: '978-0-441-17271-9' }), 201)
    expect(ok(await lib.post('/books', lib.admin, { title: 'C', authors: 'D', isbn: '9780441172719' }), 409).message).toContain('ISBN')
  })

  it('links a book to a free online edition, and only to a web address', async () => {
    const book = ok(await lib.post('/books', lib.admin, { title: 'Frankenstein', authors: 'Mary Shelley', readUrl: 'https://www.gutenberg.org/ebooks/84' }), 201)
    expect(ok(await lib.get(`/books/${book.id}`)).readUrl).toBe('https://www.gutenberg.org/ebooks/84')
    expect(ok(await lib.post('/books', lib.admin, { title: 'X', authors: 'Y', readUrl: 'javascript:alert(1)' }), 400).fieldErrors).toHaveProperty('readUrl')
  })

  it('keeps paid books in their own section, with a price and a buy link', async () => {
    const paid = ok(await lib.post('/books', lib.admin, { title: 'Atomic Habits', authors: 'James Clear', price: '499.00', buyUrl: 'https://shop.example/atomic' }), 201)
    expect(paid.price).toBe(499)
    expect(paid.buyUrl).toBe('https://shop.example/atomic')
    await lib.post('/books', lib.admin, { title: 'Deep Work', authors: 'Cal Newport', price: 299.5 })
    await lib.newBook('Emma', 'Jane Austen', 'Classics', 1)

    const list = ok(await lib.get('/books?paid=true&sort=price'))
    expect(list.content.map((b: { title: string }) => b.title)).toEqual(['Deep Work', 'Atomic Habits'])
    expect(list.content[0].price).toBe(299.5)
    expect(ok(await lib.get('/books?paid=false')).content.map((b: { title: string }) => b.title)).toEqual(['Emma'])
    expect(ok(await lib.get('/books?sort=priceDesc&paid=true')).content[0].title).toBe('Atomic Habits')
    ok(await lib.get('/books?paid=maybe'), 400)

    // A price of zero makes the book free again, and drops its buy link.
    const free = ok(await lib.put(`/books/${paid.id}`, lib.admin, { title: 'Atomic Habits', authors: 'James Clear', price: 0, buyUrl: 'https://shop.example/atomic' }))
    expect(free.price).toBeNull()
    expect(free.buyUrl).toBeNull()

    const bad = ok(await lib.post('/books', lib.admin, { title: 'X', authors: 'Y', price: -1, buyUrl: 'http://insecure.example' }), 400)
    expect(Object.keys(bad.fieldErrors).sort()).toEqual(['buyUrl', 'price'])
  })

  it('keeps the average rating up to date', async () => {
    const book = await lib.newBook('Sapiens', 'Yuval Noah Harari', 'History', 1)
    const a = await lib.newMember('A')
    const b = await lib.newMember('B')
    ok(await lib.post(`/books/${book.id}/reviews`, a.token, { rating: 5, comment: 'Brilliant' }))
    ok(await lib.post(`/books/${book.id}/reviews`, b.token, { rating: 3 }))
    ok(await lib.post(`/books/${book.id}/reviews`, b.token, { rating: 4 }))

    const detail = ok(await lib.get(`/books/${book.id}`, a.token))
    expect(detail.averageRating).toBe(4.5)
    expect(detail.ratingCount).toBe(2)
    expect(detail.myReview.rating).toBe(5)

    const reviews = ok(await lib.get(`/books/${book.id}/reviews`))
    const bReview = reviews.find((r: { memberName: string }) => r.memberName === 'B')
    ok(await lib.delete(`/reviews/${bReview.id}`, a.token), 403)
    ok(await lib.delete(`/reviews/${bReview.id}`, lib.admin), 204)
    expect(ok(await lib.get(`/books/${book.id}`)).averageRating).toBe(5)
    expect(ok(await lib.post(`/books/${book.id}/reviews`, a.token, { rating: 9 }), 400).fieldErrors).toHaveProperty('rating')
  })

  it('adds and withdraws copies, and keeps a book on loan', async () => {
    const book = await lib.newBook('Clean Code', 'Robert C. Martin', 'Technology', 1)
    const added = ok(await lib.post(`/books/${book.id}/copies`, lib.admin, { count: 2, shelfLocation: 'T-3' }), 201)
    expect(added).toHaveLength(2)
    expect(ok(await lib.get(`/books/${book.id}`)).totalCopies).toBe(3)
    ok(await lib.patch(`/copies/${added[0].id}`, lib.admin, { status: 'WITHDRAWN' }))
    expect(ok(await lib.get(`/books/${book.id}`)).totalCopies).toBe(2)

    const m = await lib.newMember('Reader')
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: m.card, barcode: book.copies[0].barcode }), 201)
    ok(await lib.delete(`/books/${book.id}`, lib.admin), 409)
    ok(await lib.patch(`/copies/${book.copies[0].id}`, lib.admin, { status: 'DAMAGED' }), 409)
  })

  it('deletes a book with no history', async () => {
    const book = await lib.newBook('Temp', 'Someone', 'Fiction', 2)
    ok(await lib.put(`/books/${book.id}`, lib.admin, { title: 'Temp 2', authors: 'Someone' }))
    expect(ok(await lib.get(`/books/${book.id}/similar`))).toEqual([])
    ok(await lib.delete(`/books/${book.id}`, lib.admin), 204)
    ok(await lib.get(`/books/${book.id}`), 404)
  })

  it('imports and exports a spreadsheet', async () => {
    const csv = [
      'isbn,title,authors,genre,publishedYear,tags,copies,description',
      '9780451524935,1984,George Orwell,Classics,1949,dystopia;politics,2,"Big Brother, watching"',
      '9780451524935,1984 again,George Orwell,Classics,1949,,1,',
      ',No author,,Classics,,,,',
      ',"The ""Quoted"" Book","Doe, Jane",Fiction,2020,,1,',
    ].join('\n')
    const result = ok(await lib.upload('/books/import', lib.admin, 'books.csv', csv))
    expect(result.imported).toBe(2)
    expect(result.skipped).toBe(2)

    const orwell = ok(await lib.get('/books?q=orwell')).content[0]
    expect(orwell.totalCopies).toBe(2)
    const detail = ok(await lib.get(`/books/${orwell.id}`))
    expect(detail.tags).toEqual(['dystopia', 'politics'])
    expect(detail.description).toBe('Big Brother, watching')
    expect(ok(await lib.get('/books?q=quoted')).content[0].authors).toBe('Doe, Jane')

    const exported = await lib.get('/books/export', lib.admin)
    expect(exported.status).toBe(200)
    expect(exported.headers.get('content-disposition')).toContain('attachment')
    expect(exported.body).toContain('isbn,title,subtitle,authors')
    expect(exported.body).toContain('"Big Brother, watching"')
    expect(exported.body).toContain('"The ""Quoted"" Book"')
  })
})

describe('spreadsheet files', () => {
  it('reads quotes, commas and line breaks', () => {
    expect(parseCsv('a,b,c\r\n"x, y","he said ""hi""","line1\nline2"\nlast,,end')).toEqual([
      ['a', 'b', 'c'],
      ['x, y', 'he said "hi"', 'line1\nline2'],
      ['last', '', 'end'],
    ])
  })

  it('quotes only when needed and stops formulas', () => {
    expect(quote('plain')).toBe('plain')
    expect(quote('a,b')).toBe('"a,b"')
    expect(quote('=HYPERLINK(1)')).toBe("'=HYPERLINK(1)")
    expect(quote(null)).toBe('')
  })
})

describe('the bundled free books', () => {
  const GENRES = new Set(['Science Fiction', 'Fantasy', 'Horror', 'Mystery', 'Thriller', 'Romance', 'Historical Fiction',
    'Adventure', 'Comics', "Children's", 'Young Adult', 'Poetry', 'Drama', 'Humor', 'Biography', 'Philosophy', 'Self-Help',
    'Business', 'Programming', 'Technology', 'Science', 'History', 'Classics', 'Fiction'])

  it('holds about ten thousand well-formed books', async () => {
    const { default: entries } = await import('../catalog/gutenberg-books.json')
    expect(entries.length).toBeGreaterThanOrEqual(9000)
    expect(entries.length).toBeLessThanOrEqual(10500)
    const ids = new Set<number>()
    const genres = new Set<string>()
    for (const e of entries as { gutenbergId: number; title: string; subtitle: string | null; authors: string; genre: string; coverUrl: string | null; description: string | null }[]) {
      expect(ids.has(e.gutenbergId), `duplicate ${e.gutenbergId}`).toBe(false)
      ids.add(e.gutenbergId)
      expect(e.title.trim().length).toBeGreaterThan(0)
      expect(e.title.length).toBeLessThanOrEqual(255)
      if (e.subtitle) expect(e.subtitle.length).toBeLessThanOrEqual(255)
      expect(e.authors.trim().length).toBeGreaterThan(0)
      expect(e.authors.length).toBeLessThanOrEqual(500)
      expect(GENRES.has(e.genre), `genre of ${e.title}`).toBe(true)
      if (e.coverUrl) expect(e.coverUrl.startsWith('https://www.gutenberg.org/')).toBe(true)
      if (e.description) expect(e.description.length).toBeLessThanOrEqual(2000)
      genres.add(e.genre)
    }
    expect(genres.size).toBeGreaterThanOrEqual(20)
  })
})
