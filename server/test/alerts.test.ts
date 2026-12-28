import { describe, expect, it } from 'vitest'
import { runJobs } from '../src/jobs'
import { library, ok } from './support'

const DAY = 24 * 60 * 60 * 1000

type Note = { id: number; type: string; title: string; message: string; link: string | null; read: boolean }

describe('staff alerts', () => {
  const lib = library()

  async function newLibrarian() {
    ok(await lib.post('/users', lib.admin, { fullName: 'Ravi Desk', email: 'ravi@test.local', password: 'password1', role: 'LIBRARIAN' }), 201)
    return lib.login('ravi@test.local', 'password1')
  }
  const alerts = async (token: string, query = ''): Promise<Note[]> => ok(await lib.get(`/notifications/history?size=100${query}`, token)).content

  it('tells staff about a new hold, a book awaiting collection and its last day, but not the member', async () => {
    const ravi = await newLibrarian()
    const book = await lib.newBook('Dune', 'Frank Herbert', 'Science Fiction', 1)
    const asha = await lib.newMember('Asha')
    const bina = await lib.newMember('Bina')
    const loan = ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: asha.card, barcode: book.copies[0].barcode }), 201)
    ok(await lib.post('/holds', bina.token, { bookId: book.id }), 201)

    for (const token of [lib.admin, ravi]) {
      const req = await alerts(token, '&category=STAFF_HOLD_REQUEST')
      expect(req).toHaveLength(1)
      expect(req[0].title).toBe('New hold: Dune')
      expect(req[0].message).toContain(bina.card)
      expect(req[0].message).not.toContain('Bina')
    }
    expect((await alerts(bina.token)).map((n) => n.type)).toEqual(['HOLD_PLACED'])

    ok(await lib.post(`/loans/${loan.id}/return`, ravi, {}))
    const waiting = await alerts(lib.admin, '&category=STAFF_AWAITING')
    expect(waiting).toHaveLength(1)
    expect(waiting[0].message).toContain(book.copies[0].barcode)
    expect(waiting[0].link).toBe('/holds?status=READY')

    const settings = ok(await lib.get('/settings'))
    lib.advance(settings.holdPickupDays * DAY - 12 * 60 * 60 * 1000)
    await runJobs(lib.deps)
    await runJobs(lib.deps)
    expect(await alerts(ravi, '&category=STAFF_EXPIRING')).toHaveLength(1)
  })

  it('sends one overdue alert per run, and none again for the same books', async () => {
    const book = await lib.newBook('Emma', 'Jane Austen', 'Classics', 2)
    const asha = await lib.newMember('Asha')
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: asha.card, barcode: book.copies[0].barcode }), 201)
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: (await lib.newMember('Bina')).card, barcode: book.copies[1].barcode }), 201)
    lib.advance(40 * DAY)
    await runJobs(lib.deps)
    await runJobs(lib.deps)
    const overdue = await alerts(lib.admin, '&category=STAFF_OVERDUE')
    expect(overdue).toHaveLength(1)
    expect(overdue[0].title).toBe('2 books went overdue')
    expect(overdue[0].link).toBe('/circulation?tab=OVERDUE')
  })

  it('alerts other staff about damaged and lost copies and payments, but not whoever did it', async () => {
    const ravi = await newLibrarian()
    const book = await lib.newBook('Ulysses', 'James Joyce', 'Classics', 3)
    const asha = await lib.newMember('Asha')
    const first = ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: asha.card, barcode: book.copies[0].barcode }), 201)
    const bina = await lib.newMember('Bina')
    const second = ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: bina.card, barcode: book.copies[1].barcode }), 201)
    ok(await lib.post(`/loans/${first.id}/return`, ravi, { condition: 'DAMAGED', damageCharge: 10 }))
    ok(await lib.post(`/loans/${second.id}/lost`, ravi))
    ok(await lib.patch(`/copies/${book.copies[2].id}`, ravi, { status: 'DAMAGED' }))

    const forAdmin = await alerts(lib.admin)
    expect(forAdmin.filter((n) => n.type === 'STAFF_DAMAGED')).toHaveLength(2)
    expect(forAdmin.filter((n) => n.type === 'STAFF_LOST')).toHaveLength(1)
    expect((await alerts(ravi)).filter((n) => n.type === 'STAFF_DAMAGED' || n.type === 'STAFF_LOST')).toHaveLength(0)

    const fine = ok(await lib.get(`/fines?status=UNPAID&q=${asha.card}`, ravi)).content.find((f: { reason: string }) => f.reason === 'DAMAGE')
    ok(await lib.post(`/fines/${fine.id}/pay`, ravi, { amount: 4, requestKey: 'k1' }))
    ok(await lib.post(`/fines/${fine.id}/pay`, ravi, { amount: 4, requestKey: 'k1' }))
    const paid = await alerts(lib.admin, '&category=STAFF_PAYMENT')
    expect(paid).toHaveLength(1)
    expect(paid[0].message).toMatch(/^Receipt RCPT-\d{6} for card /)
    expect(await alerts(ravi, '&category=STAFF_PAYMENT')).toHaveLength(0)
  })

  it('warns once when people wait for a book with no copy anyone could borrow', async () => {
    const book = await lib.newBook('Middlemarch', 'George Eliot', 'Classics', 1)
    const asha = await lib.newMember('Asha')
    const loan = ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: asha.card, barcode: book.copies[0].barcode }), 201)
    ok(await lib.post('/holds', (await lib.newMember('Bina')).token, { bookId: book.id }), 201)
    ok(await lib.post(`/loans/${loan.id}/return`, lib.admin, { condition: 'DAMAGED' }))
    await runJobs(lib.deps)
    await runJobs(lib.deps)
    const stuck = await alerts(lib.admin, '&category=STAFF_INVENTORY')
    expect(stuck).toHaveLength(1)
    expect(stuck[0].title).toBe('No usable copies: Middlemarch')
    expect(stuck[0].link).toBe(`/books/${book.id}`)
  })

  it('pages the history, filters it, counts unread and marks one kind read', async () => {
    const ravi = await newLibrarian()
    ok(await lib.post('/staff/announcements', lib.admin, { title: 'Stocktake Friday', message: 'The library closes at 4.' }), 201)
    const asha = await lib.newMember('Asha')
    const book = await lib.newBook('Dune', 'Frank Herbert', 'Science Fiction', 1)
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: asha.card, barcode: book.copies[0].barcode }), 201)
    ok(await lib.post('/holds', (await lib.newMember('Bina')).token, { bookId: book.id }), 201)

    const counts = ok(await lib.get('/notifications/counts', ravi))
    expect(counts.byType).toEqual({ STAFF_ANNOUNCE: 1, STAFF_HOLD_REQUEST: 1 })
    expect(counts.unread).toBe(2)
    const first = ok(await lib.get('/notifications/history?size=1', ravi))
    expect(first.totalElements).toBe(2)
    expect(first.content).toHaveLength(1)

    ok(await lib.post('/notifications/read-all?category=STAFF_ANNOUNCE', ravi), 204)
    expect(ok(await lib.get('/notifications/counts', ravi)).byType).toEqual({ STAFF_HOLD_REQUEST: 1 })
    expect(await alerts(ravi, '&unread=true')).toHaveLength(1)
    expect((await alerts(ravi, '&category=personal'))).toHaveLength(0)
    ok(await lib.get('/notifications/history?category=NOPE', ravi), 400)
    ok(await lib.get('/notifications/history?unread=maybe', ravi), 400)
  })

  it('lets only admins send announcements, to every active staff member', async () => {
    const ravi = await newLibrarian()
    const asha = await lib.newMember('Asha')
    ok(await lib.post('/staff/announcements', ravi, { title: 'Hi', message: 'Hello' }), 403)
    ok(await lib.post('/staff/announcements', asha.token, { title: 'Hi', message: 'Hello' }), 403)
    const bad = ok(await lib.post('/staff/announcements', lib.admin, { title: '', message: '' }), 400)
    expect(Object.keys(bad.fieldErrors)).toEqual(['title', 'message'])
    expect(ok(await lib.post('/staff/announcements', lib.admin, { title: 'Hi', message: 'Hello' }), 201).sent).toBe(2)
    expect((await alerts(ravi, '&category=STAFF_ANNOUNCE'))[0].title).toBe('Hi')
    expect(await alerts(asha.token)).toHaveLength(0)
  })
})
