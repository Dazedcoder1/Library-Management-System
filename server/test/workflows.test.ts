import { describe, expect, it } from 'vitest'
import { library, ok } from './support'

/**
 * The workflows section 15 of the librarian brief lists that other test files didn't already cover on their own:
 * desks working at the same moment, refusals at checkout, barcode uniqueness, editing a title, and collecting a hold
 * only once.
 */
describe('librarian workflows', () => {
  const lib = library()

  it('lends a copy to only one of two desks that scan it at the same moment', async () => {
    const book = await lib.newBook('Dune', 'Frank Herbert', 'Science Fiction', 1)
    const asha = await lib.newMember('Asha')
    const bina = await lib.newMember('Bina')
    const barcode = book.copies[0].barcode
    const results = await Promise.all([
      lib.post('/loans/checkout', lib.admin, { cardNumber: asha.card, barcode }),
      lib.post('/loans/checkout', lib.admin, { cardNumber: bina.card, barcode }),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([201, 409])
    const active = ok(await lib.get('/loans?status=ACTIVE', lib.admin)).content
    expect(active.filter((l: { copyBarcode?: string; barcode?: string }) => (l.copyBarcode ?? l.barcode) === barcode)).toHaveLength(1)
    expect(ok(await lib.get(`/books/${book.id}`)).availableCopies).toBe(0)
  })

  it('takes one payment when two desks record the same part payment at once', async () => {
    const asha = await lib.newMember('Asha')
    const fine = ok(await lib.post('/fines', lib.admin, { memberId: asha.id, amount: 10, reason: 'OTHER' }), 201)
    const results = await Promise.all([
      lib.post(`/fines/${fine.id}/pay`, lib.admin, { amount: 10 }),
      lib.post(`/fines/${fine.id}/pay`, lib.admin, { amount: 10 }),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
    expect(ok(await lib.get(`/fines/${fine.id}`, lib.admin)).fine?.balance ?? ok(await lib.get(`/fines/${fine.id}`, lib.admin)).balance).toBe(0)
  })

  it('refuses to lend a copy that is out, damaged, lost or withdrawn, or to an unknown or suspended member', async () => {
    const book = await lib.newBook('Emma', 'Jane Austen', 'Classics', 4)
    const asha = await lib.newMember('Asha')
    const bina = await lib.newMember('Bina')
    const [out, damaged, lost, withdrawn] = book.copies
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: asha.card, barcode: out.barcode }), 201)
    ok(await lib.patch(`/copies/${damaged.id}`, lib.admin, { status: 'DAMAGED' }))
    ok(await lib.patch(`/copies/${lost.id}`, lib.admin, { status: 'LOST' }))
    ok(await lib.patch(`/copies/${withdrawn.id}`, lib.admin, { status: 'WITHDRAWN' }))
    for (const copy of [out, damaged, lost, withdrawn]) {
      expect((await lib.post('/loans/checkout', lib.admin, { cardNumber: bina.card, barcode: copy.barcode })).status).toBe(409)
    }
    expect((await lib.post('/loans/checkout', lib.admin, { cardNumber: 'LIB-NOPE', barcode: out.barcode })).status).toBe(404)
    expect((await lib.post('/loans/checkout', lib.admin, { cardNumber: bina.card, barcode: 'BC-NOPE' })).status).toBe(404)

    const spare = await lib.newBook('Persuasion', 'Jane Austen', 'Classics', 1)
    ok(await lib.post(`/users/${bina.id}/suspend`, lib.admin, { reason: 'Unreturned books' }))
    expect((await lib.post('/loans/checkout', lib.admin, { cardNumber: bina.card, barcode: spare.copies[0].barcode })).status).toBe(409)
    // Nothing was lent along the way.
    expect(ok(await lib.get(`/books/${spare.id}`)).availableCopies).toBe(1)
  })

  it('gives every copy its own barcode, and the database refuses a second copy with the same one', async () => {
    const book = await lib.newBook('Ulysses', 'James Joyce', 'Classics', 3)
    ok(await lib.post(`/books/${book.id}/copies`, lib.admin, { count: 5 }), 201)
    const copies = ok(await lib.get(`/copies?q=${encodeURIComponent('Ulysses')}&size=50`, lib.admin)).content
    const barcodes = copies.map((c: { barcode: string }) => c.barcode)
    expect(barcodes).toHaveLength(8)
    expect(new Set(barcodes).size).toBe(8)
    await expect(
      lib.deps.db.query("insert into copies (book_id, barcode, status, acquired_at) values ($1, $2, 'AVAILABLE', now())", [book.id, barcodes[0]]),
    ).rejects.toThrow()
  })

  it('updates a title and keeps its copies', async () => {
    const book = await lib.newBook('Middlemarch', 'George Eliot', 'Classics', 2)
    const updated = ok(await lib.put(`/books/${book.id}`, lib.admin, { title: 'Middlemarch: A Study of Provincial Life', authors: 'George Eliot', genre: 'Classics', language: 'English' }))
    expect(updated.title).toBe('Middlemarch: A Study of Provincial Life')
    const detail = ok(await lib.get(`/books/${book.id}`))
    expect(detail.title).toBe('Middlemarch: A Study of Provincial Life')
    expect(detail.copies).toHaveLength(2)
    ok(await lib.put(`/books/${book.id}`, lib.admin, { title: '', authors: 'George Eliot', genre: 'Classics' }), 400)
    ok(await lib.put(`/books/${book.id}`, (await lib.newMember('Asha')).token, { title: 'Mine now', authors: 'X', genre: 'Classics' }), 403)
  })

  it('collects a ready hold once, and refuses a second hold by the same member', async () => {
    const book = await lib.newBook('Dracula', 'Bram Stoker', 'Classics', 1)
    const asha = await lib.newMember('Asha')
    const hold = ok(await lib.post('/holds', asha.token, { bookId: book.id }), 201)
    expect(hold.status).toBe('READY')
    ok(await lib.post('/holds', asha.token, { bookId: book.id }), 409)
    const both = await Promise.all([lib.post(`/holds/${hold.id}/checkout`, lib.admin, {}), lib.post(`/holds/${hold.id}/checkout`, lib.admin, {})])
    expect(both.map((r) => r.status).sort()).toEqual([201, 409])
    expect(ok(await lib.get('/loans?status=ACTIVE', lib.admin)).totalElements).toBe(1)
  })
})
