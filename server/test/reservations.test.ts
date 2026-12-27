import { describe, expect, it } from 'vitest'
import { runJobs } from '../src/jobs'
import { library, ok } from './support'

const DAY = 24 * 60 * 60 * 1000
const HOUR = 60 * 60 * 1000

describe('reservation management', () => {
  const lib = library()

  /** A book with one copy on loan to someone else, so holds on it wait in line. */
  async function busyBook(title: string) {
    const book = await lib.newBook(title, 'Someone', 'Classics', 1)
    const reader = await lib.newMember(`${title} reader`)
    const loan = ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: reader.card, barcode: book.copies[0].barcode }), 201)
    return { book, loan }
  }

  const notices = async (token: string) => ok(await lib.get('/notifications', token)) as { type: string; title: string; message: string }[]

  it('tells a member their place in line, then that the copy is ready, and lists the queue in order', async () => {
    const { book, loan } = await busyBook('Emma')
    const asha = await lib.newMember('Asha')
    lib.now += HOUR
    const bina = await lib.newMember('Bina')
    const first = ok(await lib.post('/holds', asha.token, { bookId: book.id }), 201)
    lib.now += HOUR
    ok(await lib.post('/holds', bina.token, { bookId: book.id }), 201)
    expect((await notices(bina.token))[0]).toMatchObject({ type: 'HOLD_PLACED', message: expect.stringContaining('number 2 in line') })

    const queue = ok(await lib.get('/holds?status=WAITING', lib.admin)).content
    expect(queue.map((h: { memberName: string; position: number }) => [h.memberName, h.position])).toEqual([
      ['Asha', 1],
      ['Bina', 2],
    ])
    expect(ok(await lib.get('/holds?status=WAITING&sort=newest', lib.admin)).content[0].memberName).toBe('Bina')
    expect(ok(await lib.get('/holds?q=bina', lib.admin)).totalElements).toBe(1)
    expect(ok(await lib.get(`/holds?q=${encodeURIComponent('emma')}`, lib.admin)).totalElements).toBe(2)
    ok(await lib.get('/holds?sort=random', lib.admin), 400)

    lib.now += DAY
    ok(await lib.post(`/loans/${loan.id}/return`, lib.admin))
    const ready = ok(await lib.get('/holds?status=READY', lib.admin)).content
    expect(ready[0]).toMatchObject({ id: first.id, status: 'READY' })
    expect((await notices(asha.token))[0].type).toBe('HOLD_READY')

    const s = ok(await lib.get('/holds/summary', lib.admin))
    expect(s).toMatchObject({ waiting: 1, ready: 1, active: 2, expired: 0, cancelled: 0, waitSample: 1 })
    expect(s.averageWaitDays).toBeCloseTo(1, 0)
  })

  it('puts a hold on the shelf only for the first person in line, and only when a copy is free', async () => {
    const { book } = await busyBook('Dune')
    const asha = await lib.newMember('Asha')
    const bina = await lib.newMember('Bina')
    const first = ok(await lib.post('/holds', asha.token, { bookId: book.id }), 201)
    lib.now += 1000
    const second = ok(await lib.post('/holds', bina.token, { bookId: book.id }), 201)

    const none = ok(await lib.post(`/holds/${first.id}/ready`, lib.admin), 409)
    expect(none.message).toContain('No copy of Dune is on the shelf')

    // A copy that reached the shelf without passing through the queue, as an old record or a manual fix might leave it.
    await lib.deps.db.query("insert into copies (book_id, barcode, status, acquired_at) values ($1, 'SPARE-1', 'AVAILABLE', $2)", [book.id, new Date(lib.now)])
    const skip = ok(await lib.post(`/holds/${second.id}/ready`, lib.admin), 409)
    expect(skip.message).toContain('ahead in the queue')

    const shelved = ok(await lib.post(`/holds/${first.id}/ready`, lib.admin))
    expect(shelved).toMatchObject({ status: 'READY', copyBarcode: 'SPARE-1' })
    expect((await notices(asha.token))[0].type).toBe('HOLD_READY')
    ok(await lib.post(`/holds/${first.id}/ready`, lib.admin), 409)
    ok(await lib.post(`/holds/${second.id}/ready`, asha.token), 403)
  })

  it('cancels with a reason the member sees, and passes a held copy to the next person', async () => {
    const book = await lib.newBook('Persuasion', 'Jane Austen', 'Classics', 1)
    const asha = await lib.newMember('Asha')
    const bina = await lib.newMember('Bina')
    const held = ok(await lib.post('/holds', asha.token, { bookId: book.id }), 201)
    expect(held.status).toBe('READY')
    lib.now += 1000
    ok(await lib.post('/holds', bina.token, { bookId: book.id }), 201)

    const cancelled = ok(await lib.post(`/holds/${held.id}/cancel`, lib.admin, { reason: 'Card reported lost' }))
    expect(cancelled.status).toBe('CANCELLED')
    expect((await notices(asha.token))[0]).toMatchObject({ type: 'HOLD_CANCELLED', message: expect.stringContaining('Card reported lost') })
    expect(ok(await lib.get('/holds?status=READY', lib.admin)).content[0].memberName).toBe('Bina')
    ok(await lib.post(`/holds/${held.id}/cancel`, lib.admin, {}), 409)
    ok(await lib.post(`/holds/${held.id}/cancel`, lib.admin, { reason: 'x'.repeat(201) }), 400)

    // A member cancelling their own hold gets no notice about it.
    const mine = ok(await lib.post('/holds', asha.token, { bookId: book.id }), 201)
    const before = (await notices(asha.token)).length
    ok(await lib.post(`/holds/${mine.id}/cancel`, asha.token, {}))
    expect((await notices(asha.token)).length).toBe(before)
    expect(ok(await lib.get('/holds/summary', lib.admin)).cancelled).toBe(2)
  })

  it('reminds once on the last day, and expires uncollected holds on request', async () => {
    const book = await lib.newBook('Middlemarch', 'George Eliot', 'Classics', 1)
    const asha = await lib.newMember('Asha')
    const bina = await lib.newMember('Bina')
    const held = ok(await lib.post('/holds', asha.token, { bookId: book.id }), 201)
    lib.now += 1000
    ok(await lib.post('/holds', bina.token, { bookId: book.id }), 201)

    lib.now = new Date(held.expiresAt).getTime() - 12 * HOUR
    await runJobs(lib.deps)
    await runJobs(lib.deps)
    const reminders = (await notices(asha.token)).filter((n) => n.type === 'HOLD_REMINDER')
    expect(reminders).toHaveLength(1)
    expect(ok(await lib.get('/holds/summary', lib.admin)).expiringWithinDay).toBe(1)

    expect(ok(await lib.post('/holds/expire', lib.admin)).expired).toBe(0)
    lib.now += 13 * HOUR
    expect(ok(await lib.post('/holds/expire', lib.admin)).expired).toBe(1)
    expect(ok(await lib.get('/holds?status=EXPIRED', lib.admin)).content[0].memberName).toBe('Asha')
    expect(ok(await lib.get('/holds?status=READY', lib.admin)).content[0].memberName).toBe('Bina')
    ok(await lib.post('/holds/expire', asha.token), 403)
  })
})
