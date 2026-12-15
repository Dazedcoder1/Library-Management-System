import { describe, expect, it } from 'vitest'
import { runJobs } from '../src/jobs'
import { overdueFine, type Settings } from '../src/model'
import { DAY, library, ok } from './support'

const barcode = (book: any, i: number) => book.copies[i].barcode as string // eslint-disable-line @typescript-eslint/no-explicit-any

describe('lending', () => {
  const lib = library()

  it('checks out, renews and returns on time', async () => {
    const book = await lib.newBook('Dune', 'Frank Herbert', 'Science Fiction', 1)
    const m = await lib.newMember('Riya')
    const loan = ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: m.card, barcode: barcode(book, 0) }), 201)
    expect(loan.dueAt).toBe('2026-03-16T09:00:00.000Z')
    expect(loan.canRenew).toBe(true)

    const renewed = ok(await lib.post(`/loans/${loan.id}/renew`, m.token))
    expect(renewed.dueAt).toBe('2026-03-30T09:00:00.000Z')
    expect(renewed.renewals).toBe(1)

    const other = await lib.newMember('Other')
    ok(await lib.post(`/loans/${loan.id}/renew`, other.token), 404)

    const result = ok(await lib.post('/loans/return', lib.admin, { barcode: barcode(book, 0) }))
    expect(result.fine).toBeNull()
    expect(result.loan.status).toBe('RETURNED')
    expect(ok(await lib.get(`/books/${book.id}`)).availableCopies).toBe(1)
  })

  it('charges a late fee and passes the copy to the next person waiting', async () => {
    const book = await lib.newBook('Project Hail Mary', 'Andy Weir', 'Science Fiction', 1)
    const a = await lib.newMember('Aarav')
    const b = await lib.newMember('Diya')
    const loan = ok(await lib.post('/loans/checkout', lib.admin, { memberId: a.id, barcode: barcode(book, 0) }), 201)

    const hold = ok(await lib.post('/holds', b.token, { bookId: book.id }), 201)
    expect(hold.status).toBe('WAITING')
    expect(hold.position).toBe(1)
    expect(ok(await lib.post(`/loans/${loan.id}/renew`, a.token), 409).message).toContain('waiting')

    lib.advance(17 * DAY)
    const overdue = ok(await lib.get('/loans?status=OVERDUE', lib.admin))
    expect(overdue.totalElements).toBe(1)
    expect(overdue.content[0].accruedFine).toBe(15)

    const result = ok(await lib.post(`/loans/${loan.id}/return`, lib.admin))
    expect(result.fine.amount).toBe(15)
    expect(result.holdReadyFor.memberName).toBe('Diya')
    expect(ok(await lib.get('/me/holds', b.token))[0].status).toBe('READY')
    expect(ok(await lib.get('/notifications/unread-count', b.token)).count).toBe(1)

    expect(ok(await lib.post('/loans/checkout', lib.admin, { memberId: a.id, barcode: barcode(book, 0) }), 409).message)
      .toContain('hold shelf for Diya')
    const collected = ok(await lib.post(`/holds/${hold.id}/checkout`, lib.admin), 201)
    expect(collected.memberName).toBe('Diya')
    expect(ok(await lib.get('/me/holds', b.token))).toHaveLength(0)

    const fines = ok(await lib.get(`/fines?memberId=${a.id}`, lib.admin))
    expect(fines.totalElements).toBe(1)
    ok(await lib.post(`/fines/${fines.content[0].id}/pay`, lib.admin))
    expect(ok(await lib.get('/me/summary', a.token)).outstandingFines).toBe(0)
  })

  it('caps the fine for one loan', async () => {
    const book = await lib.newBook('Sapiens', 'Yuval Noah Harari', 'History', 1)
    const a = await lib.newMember('Rohan')
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: a.card, barcode: barcode(book, 0) }), 201)
    lib.advance(200 * DAY)
    expect(ok(await lib.post('/loans/return', lib.admin, { barcode: barcode(book, 0) })).fine.amount).toBe(200)
  })

  it('stops borrowing with unpaid fines or too many loans', async () => {
    const book = await lib.newBook('Clean Code', 'Robert C. Martin', 'Technology', 6)
    const a = await lib.newMember('Ishaan')
    ok(await lib.post('/fines', lib.admin, { memberId: a.id, amount: 100, reason: 'DAMAGE' }), 201)
    expect(ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: a.card, barcode: barcode(book, 0) }), 409).message).toContain('unpaid fines')
    expect(ok(await lib.post('/holds', a.token, { bookId: book.id }), 409).message).toContain('unpaid fines')

    const fine = ok(await lib.get(`/fines?memberId=${a.id}`, lib.admin)).content[0]
    ok(await lib.post(`/fines/${fine.id}/waive`, lib.admin, { note: 'First time' }))
    for (let i = 0; i < 5; i++) ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: a.card, barcode: barcode(book, i) }), 201)
    expect(ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: a.card, barcode: barcode(book, 5) }), 409).message).toContain('most allowed')
  })

  it('makes a hold on a free copy ready at once, and expires it if nobody collects it', async () => {
    const book = await lib.newBook('The Hobbit', 'J.R.R. Tolkien', 'Fantasy', 1)
    const a = await lib.newMember('Meera')
    const b = await lib.newMember('Sara')
    expect(ok(await lib.post('/holds', a.token, { bookId: book.id }), 201).status).toBe('READY')
    ok(await lib.post('/holds', a.token, { bookId: book.id }), 409)
    const second = ok(await lib.post('/holds', b.token, { bookId: book.id }), 201)
    expect(second.status).toBe('WAITING')

    lib.advance(4 * DAY)
    expect((await runJobs(lib.deps)).expired).toBe(1)
    expect(ok(await lib.get('/me/holds', b.token))[0].status).toBe('READY')
    expect(ok(await lib.get('/me/holds', a.token))).toHaveLength(0)

    ok(await lib.delete(`/holds/${second.id}`, b.token), 204)
    expect(ok(await lib.get(`/books/${book.id}`)).availableCopies).toBe(1)
  })

  it('sends each reminder once, by the schedule or by an extra call', async () => {
    const book = await lib.newBook('Atomic Habits', 'James Clear', 'Self-help', 1)
    const a = await lib.newMember('Vihaan')
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: a.card, barcode: barcode(book, 0) }), 201)

    lib.advance(13 * DAY)
    expect(ok(await lib.raw('/jobs/housekeeping', { method: 'POST' })).reminders).toBe(1)
    expect((await runJobs(lib.deps)).reminders).toBe(0)
    lib.advance(2 * DAY)
    expect((await runJobs(lib.deps)).reminders).toBe(1)

    expect(ok(await lib.get('/notifications', a.token))[0].type).toBe('OVERDUE')
    ok(await lib.post('/notifications/read-all', a.token), 204)
    expect(ok(await lib.get('/notifications/unread-count', a.token)).count).toBe(0)
  })

  it('charges the replacement fee for a lost book', async () => {
    const book = await lib.newBook('Educated', 'Tara Westover', 'Biography', 1)
    const a = await lib.newMember('Ananya')
    const loan = ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: a.card, barcode: barcode(book, 0) }), 201)
    ok(await lib.post(`/loans/${loan.id}/lost`, lib.admin))
    expect(ok(await lib.get('/me/summary', a.token)).outstandingFines).toBe(500)
    expect(ok(await lib.get(`/books/${book.id}`)).totalCopies).toBe(0)
  })

  it('counts activity on the dashboard', async () => {
    const book = await lib.newBook('Deep Work', 'Cal Newport', 'Self-help', 2)
    const a = await lib.newMember('Asha')
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: a.card, barcode: barcode(book, 0) }), 201)
    const d = ok(await lib.get('/dashboard', lib.admin))
    expect(d.totals.activeLoans).toBe(1)
    expect(d.loansByDay).toHaveLength(30)
    expect(d.loansByDay[29].checkouts).toBe(1)
    expect(d.popularBooks[0].title).toBe('Deep Work')
    expect(d.recentActivity[0].details).toBe('checked out Deep Work to Asha')
  })
})

describe('late fees', () => {
  const due = new Date('2026-01-10T12:00:00Z')
  const at = (ms: number) => new Date(due.getTime() + ms)
  const rules = (perDay: number, cap: number) => ({ finePerDay: perDay * 100, maxFinePerLoan: cap * 100 }) as unknown as Settings

  it('charges nothing up to the due time, then every started day', () => {
    expect(overdueFine(rules(5, 200), due, due)).toBe(0)
    expect(overdueFine(rules(5, 200), due, at(60_000))).toBe(500)
    expect(overdueFine(rules(5, 200), due, at(DAY + 60_000))).toBe(1000)
    expect(overdueFine(rules(2.5, 200), due, at(3 * DAY))).toBe(750)
  })

  it('applies the cap, where zero means none', () => {
    expect(overdueFine(rules(5, 20), due, at(30 * DAY))).toBe(2000)
    expect(overdueFine(rules(5, 0), due, at(30 * DAY))).toBe(15000)
  })
})
