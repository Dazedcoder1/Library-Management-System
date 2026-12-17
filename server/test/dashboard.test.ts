import { describe, expect, it } from 'vitest'
import { readRange } from '../src/routes/dashboard'
import { DAY, library, ok } from './support'

const barcode = (book: any, i: number) => book.copies[i].barcode as string // eslint-disable-line @typescript-eslint/no-explicit-any
const day = (a: any, date: string) => a.days.find((d: any) => d.date === date) // eslint-disable-line @typescript-eslint/no-explicit-any

describe('staff overview analytics', () => {
  const lib = library()

  /** Riya and Asha each borrow a copy of Dune, Riya borrows Emma, Kabir waits for Dune, Emma comes back, then Dune runs late. */
  async function story() {
    const dune = await lib.newBook('Dune', 'Frank Herbert', 'Science Fiction', 2)
    const emma = await lib.newBook('Emma', 'Jane Austen', 'Classics', 1)
    const riya = await lib.newMember('Riya')
    const asha = await lib.newMember('Asha')
    const kabir = await lib.newMember('Kabir')
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: riya.card, barcode: barcode(dune, 0) }), 201) // 2 Mar
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: asha.card, barcode: barcode(dune, 1) }), 201)
    lib.advance(DAY) // 3 Mar
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: riya.card, barcode: barcode(emma, 0) }), 201)
    ok(await lib.post('/holds', kabir.token, { bookId: dune.id }), 201)
    lib.advance(DAY) // 4 Mar
    ok(await lib.post('/loans/return', lib.admin, { barcode: barcode(emma, 0) }))
    lib.advance(14 * DAY) // 18 Mar; Dune was due on 16 Mar
    return { dune, emma, riya, asha }
  }

  it('counts each day, each month and the overdue loans at the end of each day', async () => {
    const { dune, emma, riya, asha } = await story()
    const a = ok(await lib.get('/dashboard/analytics', lib.admin))
    expect(a.from).toBe('2026-02-17')
    expect(a.to).toBe('2026-03-18')
    expect(a.genre).toBeNull()
    expect(a.days).toHaveLength(30)
    expect(day(a, '2026-03-02').checkouts).toBe(2)
    expect(day(a, '2026-03-03')).toEqual({ date: '2026-03-03', checkouts: 1, returns: 0, overdue: 0, holdsPlaced: 1 })
    expect(day(a, '2026-03-04').returns).toBe(1)
    expect(day(a, '2026-03-15').overdue).toBe(0)
    expect(day(a, '2026-03-16').overdue).toBe(2)
    expect(day(a, '2026-03-18').overdue).toBe(2)
    expect(a.summary).toEqual({ checkouts: 3, returns: 1, holdsPlaced: 1, newMembers: 3 })
    expect(a.months).toHaveLength(12)
    expect(a.months[0].month).toBe('2025-04')
    expect(a.months[11]).toEqual({ month: '2026-03', checkouts: 3, returns: 1 })
    expect(a.popularBooks.map((b: any) => [b.bookId, b.loans])).toEqual([[dune.id, 2], [emma.id, 1]]) // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(a.activeMembers).toEqual([{ memberId: riya.id, name: 'Riya', loans: 2 }, { memberId: asha.id, name: 'Asha', loans: 1 }])
    expect(a.inventory).toEqual([
      { status: 'AVAILABLE', count: 1 }, { status: 'ON_LOAN', count: 2 }, { status: 'ON_HOLD_SHELF', count: 0 },
      { status: 'DAMAGED', count: 0 }, { status: 'LOST', count: 0 }, { status: 'WITHDRAWN', count: 0 },
    ])
    expect(a.holdDemand).toHaveLength(1)
    expect(a.holdDemand[0]).toMatchObject({ bookId: dune.id, title: 'Dune', authors: 'Frank Herbert', waiting: 1, availableCopies: 0 })
    expect(a.genres).toContainEqual({ genre: 'Science Fiction', titles: 1, checkouts: 2 })
    expect(a.genres).toContainEqual({ genre: 'Classics', titles: 1, checkouts: 1 })

    const d = ok(await lib.get('/dashboard', lib.admin))
    expect(d.totals.activeLoans).toBe(2)
    expect(d.totals.titlesOnLoan).toBe(1)
  })

  it('narrows the figures to one genre', async () => {
    const { emma } = await story()
    const a = ok(await lib.get('/dashboard/analytics?genre=Classics', lib.admin))
    expect(a.genre).toBe('Classics')
    expect(a.summary).toEqual({ checkouts: 1, returns: 1, holdsPlaced: 0, newMembers: 3 })
    expect(day(a, '2026-03-18').overdue).toBe(0)
    expect(a.popularBooks.map((b: any) => b.bookId)).toEqual([emma.id]) // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(a.holdDemand).toEqual([])
    expect(a.inventory.find((s: any) => s.status === 'ON_LOAN').count).toBe(0) // eslint-disable-line @typescript-eslint/no-explicit-any
  })

  it('takes a date range and refuses ranges it cannot show', async () => {
    await story()
    const a = ok(await lib.get('/dashboard/analytics?from=2026-03-02&to=2026-03-04', lib.admin))
    expect(a.days.map((d: any) => d.date)).toEqual(['2026-03-02', '2026-03-03', '2026-03-04']) // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(a.summary.checkouts).toBe(3)
    expect(a.months[11].month).toBe('2026-03')

    expect(ok(await lib.get('/dashboard/analytics?to=2099-01-01', lib.admin)).to).toBe('2026-03-18')
    ok(await lib.get('/dashboard/analytics?from=2026-03-10&to=2026-03-01', lib.admin), 400)
    ok(await lib.get('/dashboard/analytics?from=2025-01-01&to=2026-03-18', lib.admin), 400)
    ok(await lib.get('/dashboard/analytics?from=2026-02-30', lib.admin), 400)
    ok(await lib.get(`/dashboard/analytics?genre=${'x'.repeat(61)}`, lib.admin), 400)
  })

  it('is for staff only', async () => {
    const m = await lib.newMember('Kabir')
    ok(await lib.get('/dashboard/analytics', m.token), 403)
    ok(await lib.get('/dashboard/activity', m.token), 403)
    ok(await lib.get('/dashboard/analytics', null), 401)
  })

  it('reads ranges up to a year, both ends included', () => {
    expect(readRange(undefined, undefined, '2026-03-18')).toEqual({ from: '2026-02-17', to: '2026-03-18' })
    expect(readRange('2025-03-18', '2026-03-18', '2026-03-18')).toEqual({ from: '2025-03-18', to: '2026-03-18' })
    expect(() => readRange('2025-03-17', '2026-03-18', '2026-03-18')).toThrow('up to one year')
  })
})

describe('staff overview activity', () => {
  const lib = library()

  it('lists operational activity with links, by filter', async () => {
    const book = await lib.newBook('Dune', 'Frank Herbert', 'Science Fiction', 1)
    const m = await lib.newMember('Riya')
    lib.advance(60_000)
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: m.card, barcode: barcode(book, 0) }), 201)

    const all = ok(await lib.get('/dashboard/activity', lib.admin))
    expect(all[0]).toMatchObject({ action: 'CHECKOUT', entityType: 'BOOK', entityId: book.id, details: 'checked out Dune to Riya' })
    expect(all.map((a: any) => a.action)).not.toContain('LIBRARY_SET_UP') // eslint-disable-line @typescript-eslint/no-explicit-any

    const people = ok(await lib.get('/dashboard/activity?category=members', lib.admin))
    expect(people).toHaveLength(1)
    expect(people[0]).toMatchObject({ action: 'REGISTERED', entityType: 'MEMBER', entityId: m.id })

    const stock = ok(await lib.get('/dashboard/activity?category=inventory', lib.admin))
    expect(stock[0]).toMatchObject({ action: 'BOOK_ADDED', entityType: 'BOOK', entityId: book.id })

    expect(ok(await lib.get('/dashboard/activity?category=fines', lib.admin))).toEqual([])
    expect(ok(await lib.get('/dashboard/activity?limit=1', lib.admin))).toHaveLength(1)
    ok(await lib.get('/dashboard/activity?category=everything', lib.admin), 400)
    ok(await lib.get('/dashboard/activity?category=toString', lib.admin), 400)

    const dash = ok(await lib.get('/dashboard', lib.admin))
    expect(dash.recentActivity.map((a: any) => a.action)).not.toContain('LIBRARY_SET_UP') // eslint-disable-line @typescript-eslint/no-explicit-any
  })
})
