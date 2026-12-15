import { describe, expect, it } from 'vitest'
import { clearTextCache } from '../src/texts'
import { library, ok } from './support'

const TEXT = `The Project Gutenberg eBook of A Little Tale

*** START OF THE PROJECT GUTENBERG EBOOK A LITTLE TALE ***

CONTENTS

CHAPTER I.
CHAPTER II.

CHAPTER I.

${'Once upon a time there was a reader. '.repeat(40)}

CHAPTER II.

${'And they read happily ever after. '.repeat(40)}

*** END OF THE PROJECT GUTENBERG EBOOK A LITTLE TALE ***

Licence text that readers shouldn't see.
`

describe('reading and the admin portal', () => {
  const lib = library()

  const freeBook = async (gid: number) => ok(await lib.post('/books', lib.admin, {
    title: 'A Little Tale', authors: 'Anon', genre: 'Fiction', copies: 1, language: 'English', readUrl: `https://www.gutenberg.org/ebooks/${gid}`,
  }), 201)

  it('opens a free book in the reader and keeps the text after the first read', async () => {
    lib.gutenberg.texts.set(4242, TEXT)
    const book = await freeBook(4242)
    expect(book.readable).toBe(true)
    const plain = await lib.newBook('Not Free', 'Someone', 'Fiction', 1)
    expect(plain.readable).toBe(false)
    ok(await lib.get(`/books/${plain.id}/text`), 404)

    const text = ok(await lib.get(`/books/${book.id}/text`))
    expect(text.text.startsWith('CONTENTS')).toBe(true)
    expect(text.text).not.toContain('START OF')
    expect(text.text).not.toContain('Licence')
    expect(text.chapters.map((c: { title: string }) => c.title)).toEqual(['CHAPTER I.', 'CHAPTER II.'])

    expect(text.illustrations).toEqual([])

    clearTextCache()
    ok(await lib.get(`/books/${book.id}/text`))
    expect(lib.gutenberg.textCalls).toBe(1)
    expect(lib.gutenberg.htmlCalls).toBe(1)
  })

  it("shows the pictures from the book's HTML edition, looking them up once", async () => {
    lib.gutenberg.texts.set(4343, TEXT)
    lib.gutenberg.htmls.set(4343, `<body>*** START OF THE PROJECT GUTENBERG EBOOK A LITTLE TALE ***
      <h2>CHAPTER I.</h2><div class="figcenter"><img src="images/i001.jpg" alt="A reader"><p>The reader at home</p></div>
      <p>Once upon a time</p>*** END OF THE PROJECT GUTENBERG EBOOK A LITTLE TALE ***</body>`)
    const book = await freeBook(4343)
    const text = ok(await lib.get(`/books/${book.id}/text`))
    expect(text.illustrations).toEqual([{
      src: 'https://www.gutenberg.org/cache/epub/4343/images/i001.jpg', alt: 'A reader', caption: 'The reader at home',
      before: 'CHAPTER I.', after: 'The reader at home Once upon a time',
    }])
    clearTextCache()
    expect(ok(await lib.get(`/books/${book.id}/text`)).illustrations).toHaveLength(1)
    expect(lib.gutenberg.htmlCalls).toBe(1)
  })

  it("opens a book even when its pictures can't be looked up, and tries again next time", async () => {
    lib.gutenberg.texts.set(4444, TEXT)
    const book = await freeBook(4444)
    const real = lib.gutenberg.fetchHtml.bind(lib.gutenberg)
    lib.gutenberg.fetchHtml = async () => {
      throw new Error('down')
    }
    expect(ok(await lib.get(`/books/${book.id}/text`)).illustrations).toEqual([])
    lib.gutenberg.fetchHtml = real
    lib.gutenberg.htmls.set(4444, '<body><p>x</p><img src="images/a.png"><p>y</p></body>')
    expect(ok(await lib.get(`/books/${book.id}/text`)).illustrations).toHaveLength(1)
  })

  it('stores the texts of many books ahead of time, in the background', async () => {
    lib.gutenberg.texts.set(11, TEXT)
    lib.gutenberg.texts.set(12, TEXT)
    await freeBook(11)
    await freeBook(12)
    await freeBook(13) // Project Gutenberg has no text for this one.
    const started = ok(await lib.post('/admin/texts', lib.admin, { limit: 10 }))
    expect(started.running).toBe(true)
    ok(await lib.post('/admin/texts', lib.admin, { limit: 10 }), 409)
    await lib.settle()
    const status = ok(await lib.get('/admin/texts', lib.admin))
    expect(status.running).toBe(false)
    expect(status.stored).toBe(2)
    expect(status.failed).toBe(1)
  })

  it('keeps the reader\'s place, finished books and favourites', async () => {
    const book = await freeBook(77)
    const m = await lib.newMember('Ira')
    ok(await lib.put(`/me/reading/${book.id}`, m.token, { position: 500, percent: 30 }))
    ok(await lib.put(`/me/reading/${book.id}`, m.token, { position: 1, percent: 130 }), 400)
    ok(await lib.put(`/me/reading/${book.id}`, null, { position: 1, percent: 1 }), 401)
    expect(ok(await lib.get(`/books/${book.id}`, m.token)).myProgress).toBe(30)

    const done = ok(await lib.put(`/me/reading/${book.id}`, m.token, { position: 9000, percent: 99 }))
    expect(done.finishedAt).not.toBeNull()
    const mine = ok(await lib.get('/me/reading', m.token))
    expect(mine).toHaveLength(1)
    expect(mine[0].position).toBe(9000)

    ok(await lib.put(`/books/${book.id}/favorite`, m.token), 204)
    ok(await lib.put(`/books/${book.id}/favorite`, m.token), 204)
    expect(ok(await lib.get('/me/favorites', m.token))).toHaveLength(1)
    expect(ok(await lib.get(`/books/${book.id}`, m.token)).favorite).toBe(true)

    ok(await lib.put('/me/goal', m.token, { goal: 20 }))
    ok(await lib.put('/me/goal', m.token, { goal: 0 }), 400)
    const stats = ok(await lib.get('/me/stats', m.token))
    expect(stats.readingGoal).toBe(20)
    expect(stats.finishedThisYear).toBe(1)
    expect(stats.saved).toBe(1)

    ok(await lib.delete(`/books/${book.id}/favorite`, m.token), 204)
    ok(await lib.delete(`/me/reading/${book.id}`, m.token), 204)
    expect(ok(await lib.get('/me/reading', m.token))).toEqual([])
    expect(ok(await lib.get('/me/favorites', m.token))).toEqual([])
  })

  it('lets the admin close sign-ups, turn off reading and show an announcement', async () => {
    const settings = ok(await lib.get('/settings'))
    const saved = ok(await lib.put('/settings', lib.admin, { ...settings, announcement: 'Closed on Monday', allowRegistration: false, readerEnabled: false }))
    expect(saved.announcement).toBe('Closed on Monday')
    ok(await lib.post('/auth/register', null, { fullName: 'Late', email: 'late@test.local', password: 'password1' }), 403)
    const book = await freeBook(91)
    expect(book.readable).toBe(false)
    ok(await lib.get(`/books/${book.id}/text`), 403)
  })

  it('keeps the portal for admins', async () => {
    ok(await lib.post('/users', lib.admin, { fullName: 'Lib', email: 'lib@test.local', password: 'password1', role: 'LIBRARIAN' }), 201)
    const librarian = await lib.login('lib@test.local', 'password1')
    ok(await lib.get('/admin/overview', librarian), 403)
    ok(await lib.get('/admin/overview'), 401)
    await lib.newMember('Kabir')
    const overview = ok(await lib.get('/admin/overview', lib.admin))
    expect(overview.users.total).toBeGreaterThanOrEqual(3)
    expect(overview.signupsByDay).toHaveLength(30)
  })

  it('resets passwords and searches the activity log', async () => {
    const m = await lib.newMember('Meera')
    ok(await lib.post(`/admin/users/${m.id}/password`, lib.admin, { newPassword: 'short' }), 400)
    ok(await lib.post(`/admin/users/${m.id}/password`, lib.admin, { newPassword: 'a-brand-new-one' }), 204)
    const user = ok(await lib.get(`/users/${m.id}`, lib.admin))
    await lib.login(user.email, 'a-brand-new-one')
    expect(ok(await lib.get('/admin/activity?action=PASSWORD_RESET', lib.admin)).content[0].details).toContain('Meera')
    expect(ok(await lib.get('/admin/activity/actions', lib.admin))).toContain('PASSWORD_RESET')
  })

  it('changes many books at once and skips the ones that can\'t change', async () => {
    const a = await lib.newBook('One', 'A', 'Fiction', 1)
    const b = await lib.newBook('Two', 'B', 'Fiction', 1)
    const ids = [a.id, b.id, 999999]
    const moved = ok(await lib.post('/admin/books/bulk', lib.admin, { ids, action: 'SET_GENRE', genre: 'Staff Picks' }))
    expect(moved.done).toBe(2)
    expect(moved.skipped).toBe(1)
    expect(ok(await lib.get(`/books/${a.id}`)).genre).toBe('Staff Picks')

    ok(await lib.post('/admin/books/bulk', lib.admin, { ids, action: 'ADD_COPY' }))
    expect(ok(await lib.get(`/books/${a.id}`)).totalCopies).toBe(2)

    const m = await lib.newMember('Neel')
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: m.card, barcode: a.copies[0].barcode }), 201)
    const deleted = ok(await lib.post('/admin/books/bulk', lib.admin, { ids: ids.slice(0, 2), action: 'DELETE' }))
    expect(deleted.done).toBe(1)
    expect(deleted.errors[0]).toContain('One')
    ok(await lib.get(`/books/${b.id}`), 404)
  })

  it('moderates reviews', async () => {
    const book = await lib.newBook('Rated', 'R', 'Fiction', 1)
    const m = await lib.newMember('Sana')
    ok(await lib.post(`/books/${book.id}/reviews`, m.token, { rating: 2, comment: 'Not for me' }))
    const list = ok(await lib.get('/admin/reviews?rating=2&q=sana', lib.admin))
    expect(list.totalElements).toBe(1)
    expect(list.content[0].memberName).toBe('Sana')
    ok(await lib.delete(`/reviews/${list.content[0].id}`, lib.admin), 204)
    expect(ok(await lib.get('/admin/reviews', lib.admin)).totalElements).toBe(0)
  })

  it('adds a free book by its Project Gutenberg number', async () => {
    lib.gutenberg.records.set(1342, `<rdf:RDF>
  <pgterms:ebook rdf:about="ebooks/1342">
    <dcterms:title>Pride and Prejudice</dcterms:title>
    <dcterms:creator><pgterms:agent><pgterms:name>Austen, Jane</pgterms:name></pgterms:agent></dcterms:creator>
    <dcterms:language><rdf:Description><rdf:value rdf:datatype="x">en</rdf:value></rdf:Description></dcterms:language>
    <dcterms:subject><rdf:Description><dcam:memberOf rdf:resource="http://purl.org/dc/terms/LCSH"/><rdf:value>Love stories</rdf:value></rdf:Description></dcterms:subject>
    <dcterms:type><rdf:Description><rdf:value>Text</rdf:value></rdf:Description></dcterms:type>
    <dcterms:rights>Public domain in the USA.</dcterms:rights>
  </pgterms:ebook>
</rdf:RDF>`)
    const book = ok(await lib.post('/admin/gutenberg', lib.admin, { gutenbergId: 1342, copies: 2 }), 201)
    expect(book.title).toBe('Pride and Prejudice')
    expect(book.authors).toBe('Jane Austen')
    expect(book.genre).toBe('Romance')
    expect(book.readUrl).toBe('https://www.gutenberg.org/ebooks/1342')
    expect(book.totalCopies).toBe(2)
    ok(await lib.post('/admin/gutenberg', lib.admin, { gutenbergId: 1342 }), 409)
    ok(await lib.post('/admin/gutenberg', lib.admin, { gutenbergId: 5 }), 404)
  })
})
