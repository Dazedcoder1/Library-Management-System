import { describe, expect, it } from 'vitest'
import { library, ok } from './support'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13])
const PDF = new TextEncoder().encode('%PDF-1.7\nA tiny book\n%%EOF')

describe('covers and book files', () => {
  const lib = library()

  it('lets staff upload a cover that anyone can see', async () => {
    const book = await lib.newBook('Cover Story', 'Ann Author', 'Fiction', 1)
    const member = (await lib.newMember('Mia')).token
    ok(await lib.upload(`/books/${book.id}/cover`, member, 'cover.png', PNG), 403)
    ok(await lib.upload(`/books/${book.id}/cover`, lib.admin, 'cover.png', '<html>'), 400)
    ok(await lib.upload(`/books/${book.id}/cover`, lib.admin, 'cover.exe', PNG), 400)

    const url = ok(await lib.upload(`/books/${book.id}/cover`, lib.admin, 'cover.png', PNG)).coverUrl as string
    expect(url.startsWith(`/api/files/covers/${book.id}-`)).toBe(true)
    expect(url.endsWith('.png')).toBe(true)
    const img = await lib.raw(url)
    expect(img.status).toBe(200)
    expect(img.headers.get('content-type')).toBe('image/png')
    expect(img.bytes).toEqual(PNG)

    // A new cover replaces the old file; pointing the book at another address removes the upload.
    const second = ok(await lib.upload(`/books/${book.id}/cover`, lib.admin, 'again.png', PNG)).coverUrl
    expect((await lib.raw(url)).status).toBe(404)
    ok(await lib.put(`/books/${book.id}`, lib.admin, { title: 'Cover Story', authors: 'Ann Author', coverUrl: 'https://example.com/c.jpg' }))
    expect((await lib.raw(second)).status).toBe(404)
    expect([400, 404]).toContain((await lib.raw('/api/files/covers/..%2Fsecret')).status)
  })

  it('gives members a book file through a short-lived link', async () => {
    const book = await lib.newBook('Filed Away', 'Ann Author', 'Fiction', 1)
    expect(book.file).toBeNull()
    ok(await lib.upload(`/books/${book.id}/file`, lib.admin, 'notes.pdf', 'not a pdf'), 400)

    const detail = ok(await lib.upload(`/books/${book.id}/file`, lib.admin, 'Filed Away (2nd ed).pdf', PDF))
    expect(detail.file.name).toBe('Filed-Away-2nd-ed-.pdf')
    expect(detail.file.size).toBe(PDF.length)

    ok(await lib.get(`/books/${book.id}/file`), 401)
    const member = (await lib.newMember('Max')).token
    const url = ok(await lib.get(`/books/${book.id}/file`, member)).url as string
    expect(url.startsWith('/api/files/download?')).toBe(true)

    const file = await lib.raw(url)
    expect(file.status).toBe(200)
    expect(file.bytes).toEqual(PDF)
    expect(file.headers.get('content-disposition')).toMatch(/^attachment; filename="Filed-Away-2nd-ed-.pdf"/)

    expect((await lib.raw(url.replace('sig=', 'sig=0'))).status).toBe(403)
    expect((await lib.raw(url.replace('key=books', 'key=covers'))).status).toBe(403)
    lib.advance(16 * 60_000)
    expect((await lib.raw(url)).status).toBe(403)

    ok(await lib.delete(`/books/${book.id}/file`, member), 403)
    expect(ok(await lib.delete(`/books/${book.id}/file`, lib.admin)).file).toBeNull()
    expect([...lib.storage.files.keys()].filter((k) => k.startsWith('books/'))).toEqual([])
    ok(await lib.get(`/books/${book.id}/file`, member), 404)
  })

  it('removes a deleted book\'s files and shows admins where files are kept', async () => {
    const book = await lib.newBook('Short Lived', 'Ann Author', 'Fiction', 1)
    ok(await lib.upload(`/books/${book.id}/file`, lib.admin, 'story.txt', 'Once upon a time.'))
    const url = ok(await lib.get(`/books/${book.id}/file`, lib.admin)).url as string
    expect((await lib.raw(url)).body).toBe('Once upon a time.')

    const status = ok(await lib.get('/admin/storage', lib.admin))
    expect(status.kind).toBe('memory')
    expect(status.bookFiles).toBeGreaterThanOrEqual(1)
    ok(await lib.get('/admin/storage', (await lib.newMember('Nia')).token), 403)

    ok(await lib.upload(`/books/${book.id}/cover`, lib.admin, 'cover.png', PNG))
    expect(lib.storage.files.size).toBe(2)
    ok(await lib.delete(`/books/${book.id}`, lib.admin), 204)
    expect(lib.storage.files.size).toBe(0)
  })
})
