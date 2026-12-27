import { describe, expect, it } from 'vitest'
import { library, ok } from './support'

const DAY = 24 * 60 * 60 * 1000

describe('member management', () => {
  const lib = library()

  it('sorts the directory and filters it to members who need attention', async () => {
    const asha = await lib.newMember('Asha')
    lib.now += DAY
    const bina = await lib.newMember('Bina')
    lib.now += DAY
    const chen = await lib.newMember('Chen')
    const book = await lib.newBook('Dune', 'Frank Herbert', 'Science Fiction', 3)
    const emma = await lib.newBook('Emma', 'Jane Austen', 'Classics', 1)
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: bina.card, barcode: book.copies[0].barcode }), 201)
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: bina.card, barcode: emma.copies[0].barcode }), 201)
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: chen.card, barcode: book.copies[1].barcode }), 201)
    ok(await lib.post('/fines', lib.admin, { memberId: asha.id, amount: 20, reason: 'OTHER' }), 201)

    const names = async (query: string) => ok(await lib.get(`/users?role=MEMBER&${query}`, lib.admin)).content.map((u: { fullName: string }) => u.fullName)
    expect(await names('sort=name')).toEqual(['Asha', 'Bina', 'Chen'])
    expect(await names('sort=newest')).toEqual(['Chen', 'Bina', 'Asha'])
    expect(await names('sort=oldest')).toEqual(['Asha', 'Bina', 'Chen'])
    expect(await names('sort=loans')).toEqual(['Bina', 'Chen', 'Asha'])
    expect((await names('sort=fines'))[0]).toBe('Asha')
    expect(await names('standing=loans')).toEqual(['Bina', 'Chen'])
    expect(await names('standing=fines')).toEqual(['Asha'])
    expect(await names('standing=overdue')).toEqual([])

    lib.now += 20 * DAY
    expect(await names('standing=overdue&sort=overdue')).toEqual(['Bina', 'Chen'])
    expect(ok(await lib.get('/users?standing=overdue', lib.admin)).totalElements).toBe(2)
    ok(await lib.get('/users?sort=richest', lib.admin), 400)
    ok(await lib.get('/users?standing=nice', lib.admin), 400)
  })

  it('says whether a member can borrow, with every reason they cannot', async () => {
    const m = await lib.newMember('Asha')
    const fine = ok(await lib.get(`/users/${m.id}/eligibility`, lib.admin))
    expect(fine).toMatchObject({ canBorrow: true, problems: [], activeLoans: 0, maxActiveLoans: 5, loansLeft: 5, fineBlockThreshold: 100, loanDays: 14 })

    for (let i = 0; i < 5; i++) {
      const b = await lib.newBook(`Book ${i}`, 'Someone', 'Classics', 1)
      ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: m.card, barcode: b.copies[0].barcode }), 201)
    }
    ok(await lib.post('/fines', lib.admin, { memberId: m.id, amount: 150, reason: 'OTHER' }), 201)
    const blocked = ok(await lib.get(`/users/${m.id}/eligibility`, lib.admin))
    expect(blocked.canBorrow).toBe(false)
    expect(blocked.problems).toHaveLength(2)
    expect(blocked.problems[0]).toContain('unpaid fines')
    expect(blocked.problems[1]).toContain('5 books out')
    expect(blocked).toMatchObject({ loansLeft: 0, outstandingFines: 150 })

    ok(await lib.get(`/users/${m.id}/eligibility`, m.token), 403)
    ok(await lib.get('/users/9999/eligibility', lib.admin), 404)
  })

  it('suspends and reactivates with a reason kept in the account activity, and blocks borrowing meanwhile', async () => {
    const m = await lib.newMember('Asha')
    const book = await lib.newBook('Dune', 'Frank Herbert', 'Science Fiction', 1)

    const suspended = ok(await lib.post(`/users/${m.id}/suspend`, lib.admin, { reason: 'Card reported lost' }))
    expect(suspended.status).toBe('SUSPENDED')
    ok(await lib.post(`/users/${m.id}/suspend`, lib.admin, {}), 409)
    const elig = ok(await lib.get(`/users/${m.id}/eligibility`, lib.admin))
    expect(elig.problems[0]).toContain('suspended')
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: m.card, barcode: book.copies[0].barcode }), 409)

    expect(ok(await lib.post(`/users/${m.id}/reactivate`, lib.admin, null)).status).toBe('ACTIVE')
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: m.card, barcode: book.copies[0].barcode }), 201)

    const activity = ok(await lib.get(`/users/${m.id}/activity`, lib.admin))
    const lines = activity.map((a: { action: string; details: string }) => `${a.action} ${a.details}`)
    expect(lines).toContain('MEMBER_SUSPENDED suspended Asha: Card reported lost')
    expect(lines).toContain('MEMBER_REACTIVATED reactivated Asha')
    expect(activity[0].createdAt >= activity.at(-1).createdAt).toBe(true)

    ok(await lib.post(`/users/${m.id}/suspend`, m.token, {}), 403)
    ok(await lib.post(`/users/${m.id}/suspend`, lib.admin, { reason: 'x'.repeat(201) }), 400)
    ok(await lib.get(`/users/${m.id}/activity`, m.token), 403)
  })

  it('keeps staff accounts and your own account out of a librarian’s reach', async () => {
    const librarian = ok(await lib.post('/users', lib.admin, { fullName: 'Lib', email: 'lib@test.local', password: 'password1', role: 'LIBRARIAN' }), 201)
    const libToken = await lib.login('lib@test.local', 'password1')
    const other = ok(await lib.post('/users', lib.admin, { fullName: 'Other Lib', email: 'lib2@test.local', password: 'password1', role: 'LIBRARIAN' }), 201)
    ok(await lib.post(`/users/${other.id}/suspend`, libToken, {}), 403)
    ok(await lib.post(`/users/${librarian.id}/suspend`, libToken, {}), 409)
    ok(await lib.post(`/users/${other.id}/suspend`, lib.admin, {}))
  })

  it('records changes to a member’s details and role without the values themselves', async () => {
    const m = await lib.newMember('Asha')
    ok(await lib.put(`/users/${m.id}`, lib.admin, { fullName: 'Asha Rao', phone: '555-0100', status: 'ACTIVE', role: 'LIBRARIAN' }))
    const details = ok(await lib.get(`/users/${m.id}/activity`, lib.admin)).map((a: { details: string }) => a.details)
    expect(details).toContain('changed the name and phone number of Asha Rao')
    expect(details).toContain('made Asha Rao a librarian')
    expect(details.join(' ')).not.toContain('555-0100')
  })
})
