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
    // One notice when the hold joined the queue, one when the copy came back for her.
    expect(ok(await lib.get('/notifications/unread-count', b.token)).count).toBe(2)
    expect(ok(await lib.get('/notifications', b.token)).map((n: { type: string }) => n.type)).toEqual(['HOLD_READY', 'HOLD_PLACED'])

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
    // One copy of a title at a time, so the limit is reached with five different titles.
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: a.card, barcode: barcode(book, 0) }), 201)
    expect(ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: a.card, barcode: barcode(book, 1) }), 409).message)
      .toContain('already has a copy of this book')
    for (let i = 0; i < 4; i++) {
      const other = await lib.newBook(`Volume ${i}`, 'Robert C. Martin', 'Technology', 1)
      ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: a.card, barcode: barcode(other, 0) }), 201)
    }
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

describe('the circulation desk', () => {
  const lib = library()

  it('previews an issue with every problem, then records who issued it', async () => {
    const book = await lib.newBook('Middlemarch', 'George Eliot', 'Fiction', 2)
    const m = await lib.newMember('Kavya')
    const preview = ok(await lib.post('/loans/checkout/preview', lib.admin, { cardNumber: m.card, barcode: barcode(book, 0) }))
    expect(preview.problems).toEqual([])
    expect(preview.member).toMatchObject({ id: m.id, fullName: 'Kavya', activeLoans: 0, outstandingFines: 0 })
    expect(preview.copy).toMatchObject({ barcode: barcode(book, 0), status: 'AVAILABLE', bookTitle: 'Middlemarch' })
    expect(preview.dueAt).toBe('2026-03-16T09:00:00.000Z')
    expect(preview.fulfilsHold).toBe(false)
    // Nothing changed.
    expect(ok(await lib.get(`/books/${book.id}`)).availableCopies).toBe(2)

    const loan = ok(await lib.post('/loans/checkout', lib.admin, { memberId: m.id, barcode: barcode(book, 0) }), 201)
    expect(loan.issuedByName).toBe('Admin')
    expect(loan.returnedByName).toBeNull()

    ok(await lib.post('/fines', lib.admin, { memberId: m.id, amount: 100, reason: 'OTHER' }), 201)
    const blocked = ok(await lib.post('/loans/checkout/preview', lib.admin, { memberId: m.id, barcode: barcode(book, 0) }))
    expect(blocked.problems).toHaveLength(2)
    expect(blocked.problems[0]).toContain('unpaid fines')
    expect(blocked.problems[1]).toContain('already on loan')
    expect(ok(await lib.post('/loans/checkout/preview', lib.admin, { memberId: m.id, barcode: 'NOPE-1' }), 404).message)
      .toBe('No copy has this barcode.')
    const member = ok(await lib.post('/loans/checkout/preview', m.token, { memberId: m.id, barcode: barcode(book, 1) }), 403)
    expect(member.message).toBeTruthy()
  })

  it('previews a late return with the fee worked out, and keeps renewal history', async () => {
    const book = await lib.newBook('Emma', 'Jane Austen', 'Fiction', 1)
    const m = await lib.newMember('Rohan')
    const waiting = await lib.newMember('Sara')
    const loan = ok(await lib.post('/loans/checkout', lib.admin, { memberId: m.id, barcode: barcode(book, 0) }), 201)
    ok(await lib.post(`/loans/${loan.id}/renew`, m.token))
    ok(await lib.post('/holds', waiting.token, { bookId: book.id }), 201)

    lib.advance(30 * DAY)
    const preview = ok(await lib.post('/loans/return/preview', lib.admin, { barcode: barcode(book, 0) }))
    expect(preview.loan.id).toBe(loan.id)
    expect(preview.daysLate).toBe(2)
    expect(preview.overdueFine).toBe(10)
    expect(preview.nextInLine).toBe('Sara')
    expect(ok(await lib.get(`/loans/${loan.id}`, lib.admin)).status).toBe('ACTIVE')

    const result = ok(await lib.post('/loans/return', lib.admin, { barcode: barcode(book, 0) }))
    expect(result.fine.amount).toBe(preview.overdueFine)
    expect(result.damageFine).toBeNull()
    expect(result.loan.returnedByName).toBe('Admin')
    expect(result.loan.returnCondition).toBe('GOOD')

    const detail = ok(await lib.get(`/loans/${loan.id}`, m.token))
    expect(detail.renewalHistory).toHaveLength(1)
    expect(detail.renewalHistory[0]).toMatchObject({
      renewedByName: 'Rohan', oldDueAt: '2026-03-16T09:00:00.000Z', newDueAt: '2026-03-30T09:00:00.000Z',
    })
    expect(detail.fines).toHaveLength(1)
    ok(await lib.get(`/loans/${loan.id}`, waiting.token), 404)

    expect(ok(await lib.post('/loans/return/preview', lib.admin, { barcode: barcode(book, 0) }), 409).message).toBe("This copy isn't on loan.")
    expect(ok(await lib.post('/loans/return', lib.admin, { barcode: barcode(book, 0) }), 409).message).toBe("This copy isn't on loan.")
  })

  it('explains every reason a renewal is refused and records who renewed', async () => {
    const book = await lib.newBook('Persuasion', 'Jane Austen', 'Fiction', 1)
    const m = await lib.newMember('Ishaan')
    const other = await lib.newMember('Tara')
    const loan = ok(await lib.post('/loans/checkout', lib.admin, { memberId: m.id, barcode: barcode(book, 0) }), 201)

    const first = ok(await lib.get(`/loans/${loan.id}/renewal`, m.token))
    expect(first).toMatchObject({ eligible: true, problems: [], newDueAt: '2026-03-30T09:00:00.000Z', renewalDays: 14, renewalsLeft: 2, waitingHolds: 0 })
    expect(first.loan.renewBlockedReason).toBeNull()
    ok(await lib.get(`/loans/${loan.id}/renewal`, other.token), 404)
    // Nothing changed.
    expect(ok(await lib.get(`/loans/${loan.id}`, m.token)).renewals).toBe(0)

    // Staff renew at the desk; the member renews online. Both are kept, and told apart.
    ok(await lib.post(`/loans/${loan.id}/renew`, lib.admin))
    ok(await lib.post(`/loans/${loan.id}/renew`, m.token))
    const used = ok(await lib.get(`/loans/${loan.id}/renewal`, lib.admin))
    expect(used.eligible).toBe(false)
    expect(used.renewalsLeft).toBe(0)
    expect(used.problems).toEqual(['This book has been renewed the most times allowed (2).'])
    expect(used.loan.canRenew).toBe(false)
    expect(used.loan.renewBlockedReason).toBe(used.problems[0])
    const history = ok(await lib.get(`/loans/${loan.id}`, lib.admin)).renewalHistory
    expect(history.map((r: { renewedByName: string; byMember: boolean }) => [r.renewedByName, r.byMember])).toEqual([['Admin', false], ['Ishaan', true]])

    // A second loan: the borrower's own hold doesn't block, someone else's does, and so do fines; every reason is listed.
    const book2 = await lib.newBook('Sanditon', 'Jane Austen', 'Fiction', 1)
    const loan2 = ok(await lib.post('/loans/checkout', lib.admin, { memberId: m.id, barcode: barcode(book2, 0) }), 201)
    ok(await lib.post('/holds', other.token, { bookId: book2.id }), 201)
    ok(await lib.post('/fines', lib.admin, { memberId: m.id, amount: 100, reason: 'OTHER' }), 201)
    const blocked = ok(await lib.get(`/loans/${loan2.id}/renewal`, m.token))
    expect(blocked.waitingHolds).toBe(1)
    expect(blocked.problems).toHaveLength(2)
    expect(blocked.problems[0]).toContain('waiting')
    expect(blocked.problems[1]).toContain('unpaid fines')
    expect(ok(await lib.post(`/loans/${loan2.id}/renew`, m.token), 409).message).toBe(blocked.problems[0])
    const mine = ok(await lib.get('/me/loans', m.token)).find((l: { id: number }) => l.id === loan2.id)
    expect(mine.canRenew).toBe(false)
    expect(mine.renewBlockedReason).toContain('waiting')

    lib.advance(40 * DAY)
    const late = ok(await lib.get(`/loans/${loan2.id}/renewal`, m.token))
    expect(late.problems[0]).toBe("Overdue books can't be renewed. Please return it.")
    ok(await lib.post('/loans/return', lib.admin, { barcode: barcode(book2, 0) }))
    expect(ok(await lib.get(`/loans/${loan2.id}/renewal`, m.token))).toMatchObject({ eligible: false, problems: ['This loan has already ended.'], newDueAt: null })
  })

  it('takes a damaged copy off the shelf and charges what the desk entered', async () => {
    const book = await lib.newBook('Ulysses', 'James Joyce', 'Fiction', 1)
    const m = await lib.newMember('Neel')
    const waiting = await lib.newMember('Asha')
    const loan = ok(await lib.post('/loans/checkout', lib.admin, { memberId: m.id, barcode: barcode(book, 0) }), 201)
    ok(await lib.post('/holds', waiting.token, { bookId: book.id }), 201)
    ok(await lib.post(`/loans/${loan.id}/return`, lib.admin, { condition: 'GOOD', damageCharge: 5 }), 400)

    const result = ok(await lib.post(`/loans/${loan.id}/return`, lib.admin, { condition: 'DAMAGED', damageCharge: 12.5, note: 'Water damage' }))
    expect(result.loan.returnCondition).toBe('DAMAGED')
    expect(result.damageFine).toMatchObject({ amount: 12.5, reason: 'DAMAGE', note: 'Water damage' })
    expect(result.holdReadyFor).toBeNull()
    const detail = ok(await lib.get(`/books/${book.id}`))
    expect(detail.copies[0].status).toBe('DAMAGED')
    expect(ok(await lib.get('/me/holds', waiting.token))[0].status).toBe('WAITING')
  })

  it('finds loans by receipt reference and sorts the history', async () => {
    const a = await lib.newBook('Beloved', 'Toni Morrison', 'Fiction', 1)
    const b = await lib.newBook('Atonement', 'Ian McEwan', 'Fiction', 1)
    const m = await lib.newMember('Meera')
    const first = ok(await lib.post('/loans/checkout', lib.admin, { memberId: m.id, barcode: barcode(a, 0) }), 201)
    ok(await lib.post('/loans/checkout', lib.admin, { memberId: m.id, barcode: barcode(b, 0) }), 201)
    const ref = `TX-${String(first.id).padStart(6, '0')}`
    const found = ok(await lib.get(`/loans?status=ALL&q=${ref}`, lib.admin))
    expect(found.content.map((l: { id: number }) => l.id)).toEqual([first.id])
    const byTitle = ok(await lib.get('/loans?status=ALL&sort=title&dir=asc', lib.admin))
    expect(byTitle.content.map((l: { bookTitle: string }) => l.bookTitle)).toEqual(['Atonement', 'Beloved'])
    const byTitleDesc = ok(await lib.get('/loans?status=ALL&sort=title&dir=desc', lib.admin))
    expect(byTitleDesc.content[0].bookTitle).toBe('Beloved')
  })

  it('filters the history by dates, librarian, member, book and how it came back', async () => {
    const a = await lib.newBook('Beloved', 'Toni Morrison', 'Fiction', 2)
    const b = await lib.newBook('Atonement', 'Ian McEwan', 'Fiction', 1)
    const m = await lib.newMember('Meera')
    const n = await lib.newMember('Neel')
    const staffUser = ok(await lib.post('/users', lib.admin, { fullName: 'Ravi Desk', email: 'ravi@test.local', password: 'password1', role: 'LIBRARIAN' }), 201)
    const ravi = await lib.login('ravi@test.local', 'password1')
    const ids = (page: { content: { id: number }[] }) => page.content.map((l) => l.id)

    // Day 1: the admin issues Beloved to Meera. Day 3: Ravi issues Beloved and Atonement to Neel.
    const first = ok(await lib.post('/loans/checkout', lib.admin, { memberId: m.id, barcode: barcode(a, 0) }), 201)
    await lib.advance(2 * DAY)
    const second = ok(await lib.post('/loans/checkout', ravi, { memberId: n.id, barcode: barcode(a, 1) }), 201)
    const third = ok(await lib.post('/loans/checkout', ravi, { memberId: n.id, barcode: barcode(b, 0) }), 201)
    // Ravi takes Meera's copy back damaged; the admin takes Atonement back in good order.
    ok(await lib.post(`/loans/${first.id}/return`, ravi, { condition: 'DAMAGED' }))
    ok(await lib.post(`/loans/${third.id}/return`, lib.admin, { condition: 'GOOD' }))

    const issuedDay3 = ok(await lib.get(`/loans?status=ALL&from=${encodeURIComponent('2026-03-04T00:00:00Z')}&to=${encodeURIComponent('2026-03-05T00:00:00Z')}`, lib.admin))
    expect(ids(issuedDay3).sort()).toEqual([second.id, third.id].sort())
    const issuedDay1 = ok(await lib.get(`/loans?status=ALL&dates=checkedOut&to=${encodeURIComponent('2026-03-03T00:00:00Z')}`, lib.admin))
    expect(ids(issuedDay1)).toEqual([first.id])
    const returned = ok(await lib.get(`/loans?status=ALL&dates=returned&from=${encodeURIComponent('2026-03-04T00:00:00Z')}`, lib.admin))
    expect(ids(returned).sort()).toEqual([first.id, third.id].sort())

    // A librarian matches loans they issued or checked in.
    const byRavi = ok(await lib.get(`/loans?status=ALL&librarianId=${staffUser.id}`, lib.admin))
    expect(ids(byRavi).sort()).toEqual([first.id, second.id, third.id].sort())
    expect(ids(ok(await lib.get(`/loans?status=ALL&librarianId=${staffUser.id}&memberId=${m.id}`, lib.admin)))).toEqual([first.id])
    expect(ids(ok(await lib.get(`/loans?status=ALL&bookId=${b.id}`, lib.admin)))).toEqual([third.id])
    expect(ids(ok(await lib.get('/loans?status=ALL&condition=damaged', lib.admin)))).toEqual([first.id])
    expect(ok(await lib.get('/loans?status=ALL&size=2', lib.admin))).toMatchObject({ size: 2, totalElements: 3, totalPages: 2 })

    const librarians = ok(await lib.get('/loans/librarians', lib.admin))
    expect(librarians.map((x: { fullName: string }) => x.fullName)).toEqual(['Admin', 'Ravi Desk'])
    ok(await lib.get('/loans/librarians', m.token), 403)

    ok(await lib.get('/loans?status=ALL&condition=soggy', lib.admin), 400)
    ok(await lib.get('/loans?status=ALL&dates=lent', lib.admin), 400)
    ok(await lib.get('/loans?status=ALL&from=yesterday', lib.admin), 400)
    ok(await lib.get(`/loans?status=ALL&from=${encodeURIComponent('2026-03-05T00:00:00Z')}&to=${encodeURIComponent('2026-03-04T00:00:00Z')}`, lib.admin), 400)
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
