import { describe, expect, it } from 'vitest'
import { library, ok } from './support'

describe('inventory management', () => {
  const lib = library()

  it('counts titles and physical copies apart, with copies by status and condition', async () => {
    const dune = await lib.newBook('Dune', 'Frank Herbert', 'Science Fiction', 3)
    await lib.newBook('Emma', 'Jane Austen', 'Classics', 1)
    await lib.newBook('No Copies Yet', 'Someone', 'Classics', 0)
    const m = await lib.newMember('Asha')
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: m.card, barcode: dune.copies[0].barcode }), 201)
    ok(await lib.patch(`/copies/${dune.copies[1].id}`, lib.admin, { status: 'DAMAGED', condition: 'POOR' }))

    const s = ok(await lib.get('/inventory/summary', lib.admin))
    expect(s.titles).toBe(3)
    expect(s.copies).toBe(4)
    expect(s.byStatus).toMatchObject({ AVAILABLE: 2, ON_LOAN: 1, DAMAGED: 1, LOST: 0, WITHDRAWN: 0, ON_HOLD_SHELF: 0 })
    expect(s.byCondition).toMatchObject({ GOOD: 3, POOR: 1, NEW: 0, FAIR: 0 })
    ok(await lib.get('/inventory/summary', m.token), 403)
  })

  it('searches, filters, sorts and pages copies on the server', async () => {
    const dune = await lib.newBook('Dune', 'Frank Herbert', 'Science Fiction', 2)
    await lib.newBook('Emma', 'Jane Austen', 'Classics', 3)
    ok(await lib.patch(`/copies/${dune.copies[0].id}`, lib.admin, { shelfLocation: 'SF-1', condition: 'NEW' }))

    const all = ok(await lib.get('/copies?size=2&sort=title', lib.admin))
    expect(all.totalElements).toBe(5)
    expect(all.content).toHaveLength(2)
    expect(all.content[0].bookTitle).toBe('Dune')
    expect(ok(await lib.get('/copies?q=austen', lib.admin)).totalElements).toBe(3)
    expect(ok(await lib.get(`/copies?q=${dune.copies[1].barcode}`, lib.admin)).content[0].id).toBe(dune.copies[1].id)
    expect(ok(await lib.get('/copies?condition=NEW', lib.admin)).content.map((c: { shelfLocation: string }) => c.shelfLocation)).toEqual(['SF-1'])
    expect(ok(await lib.get('/copies?shelf=sf', lib.admin)).totalElements).toBe(1)
    expect(ok(await lib.get('/copies?genre=classics&status=AVAILABLE', lib.admin)).totalElements).toBe(3)
    for (const sort of ['barcode', 'shelf', 'newest', 'oldest', 'status']) ok(await lib.get(`/copies?sort=${sort}`, lib.admin))
    ok(await lib.get('/copies?sort=nonsense', lib.admin), 400)
    ok(await lib.get('/copies?status=BROKEN', lib.admin), 400)
    ok(await lib.get('/copies', null), 401)
  })

  it('changes many copies at once, or none when one of them is on loan', async () => {
    const book = await lib.newBook('Dune', 'Frank Herbert', 'Science Fiction', 3)
    const ids = book.copies.map((c: { id: number }) => c.id)
    expect(ok(await lib.post('/copies/bulk', lib.admin, { ids, shelfLocation: 'B-2', condition: 'FAIR' })).updated).toBe(3)
    const moved = ok(await lib.get('/copies?shelf=B-2', lib.admin))
    expect(moved.totalElements).toBe(3)
    expect(moved.content.every((c: { condition: string }) => c.condition === 'FAIR')).toBe(true)

    const m = await lib.newMember('Asha')
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: m.card, barcode: book.copies[0].barcode }), 201)
    const refused = ok(await lib.post('/copies/bulk', lib.admin, { ids, status: 'WITHDRAWN' }), 409)
    expect(refused.message).toContain(book.copies[0].barcode)
    expect(ok(await lib.get('/copies?status=WITHDRAWN', lib.admin)).totalElements).toBe(0)

    expect(ok(await lib.post('/copies/bulk', lib.admin, { ids: ids.slice(1), status: 'WITHDRAWN' })).updated).toBe(2)
    expect(ok(await lib.get('/inventory/summary', lib.admin)).byStatus.WITHDRAWN).toBe(2)
    expect(ok(await lib.post('/copies/bulk', lib.admin, { ids: ids.slice(1), clearShelf: true })).updated).toBe(2)
    expect(ok(await lib.get('/copies?shelf=B-2', lib.admin)).totalElements).toBe(1)

    expect(ok(await lib.post('/copies/bulk', lib.admin, { ids: [] }), 400).fieldErrors).toHaveProperty('ids')
    expect(ok(await lib.post('/copies/bulk', lib.admin, { ids: [ids[0]] }), 400).fieldErrors.ids).toContain('change')
    ok(await lib.post('/copies/bulk', lib.admin, { ids: [ids[0]], status: 'ON_LOAN' }), 400)
    ok(await lib.post('/copies/bulk', lib.admin, { ids: [999999], condition: 'GOOD' }), 404)
    ok(await lib.post('/copies/bulk', m.token, { ids, condition: 'GOOD' }), 403)
  })

  it("shows a copy's lending history and exports copies safely", async () => {
    const book = await lib.newBook('=HYPERLINK("x")', 'Frank Herbert', 'Science Fiction', 1)
    const m = await lib.newMember('Asha')
    const loan = ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: m.card, barcode: book.copies[0].barcode }), 201)
    ok(await lib.post(`/loans/${loan.id}/return`, lib.admin))

    const history = ok(await lib.get(`/copies/${book.copies[0].id}/loans`, lib.admin))
    expect(history).toHaveLength(1)
    expect(history[0]).toMatchObject({ memberCard: m.card, status: 'RETURNED' })
    ok(await lib.get('/copies/999999/loans', lib.admin), 404)

    const csv = await lib.raw('/api/copies/export', { headers: { Authorization: `Bearer ${lib.admin}` } })
    expect(csv.status).toBe(200)
    const text = String(csv.body)
    expect(text).toContain('barcode,title,authors')
    expect(text).toContain(`"'=HYPERLINK(""x"")"`)
    expect(text).toContain(',1\r\n')
  })

  it('checks an import without changing anything', async () => {
    await lib.newBook('Existing', 'Someone', 'Classics', 1)
    const csv = 'isbn,title,authors,pages\n9780441172719,Dune,Frank Herbert,412\n,Broken,,10\n,Emma,Jane Austen,lots\n'
    const check = ok(await lib.upload('/books/import?dryRun=true', lib.admin, 'books.csv', csv))
    expect(check).toMatchObject({ imported: 1, skipped: 2, dryRun: true })
    expect(check.errors).toHaveLength(2)
    expect(ok(await lib.get('/books?q=dune')).totalElements).toBe(0)
    expect(ok(await lib.get('/inventory/summary', lib.admin)).titles).toBe(1)

    const real = ok(await lib.upload('/books/import', lib.admin, 'books.csv', csv))
    expect(real).toMatchObject({ imported: 1, skipped: 2 })
    expect(real.dryRun).toBeUndefined()
    expect(ok(await lib.get('/books?q=dune')).totalElements).toBe(1)
  })
})
