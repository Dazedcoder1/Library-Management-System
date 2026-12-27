import { describe, expect, it } from 'vitest'
import { library, ok } from './support'

const DAY = 24 * 60 * 60 * 1000

describe('fines and payments', () => {
  const lib = library()

  async function charge(memberId: number, amount: number, reason = 'OTHER', note?: string) {
    return ok(await lib.post('/fines', lib.admin, { memberId, amount, reason, note }), 201)
  }

  it('takes part payments down to nothing, with a receipt for each and the balance kept exact', async () => {
    const m = await lib.newMember('Asha')
    const fine = await charge(m.id, 10.3, 'DAMAGE', 'Torn cover')
    expect(fine).toMatchObject({ amount: 10.3, paidAmount: 0, balance: 10.3, status: 'UNPAID', memberCard: m.card })

    const first = ok(await lib.post(`/fines/${fine.id}/pay`, lib.admin, { amount: 0.1, method: 'CARD', reference: 'Slip 42' }))
    expect(first.fine).toMatchObject({ paidAmount: 0.1, balance: 10.2, status: 'UNPAID' })
    expect(first.payment).toMatchObject({ amount: 0.1, method: 'CARD', reference: 'Slip 42', balanceAfter: 10.2, receivedByName: 'Admin', fineReason: 'DAMAGE' })
    // Amounts in hundredths stay exact: 0.1 + 0.2 is 0.3, not 0.30000000000000004.
    const second = ok(await lib.post(`/fines/${fine.id}/pay`, lib.admin, { amount: 0.2 }))
    expect(second.fine.balance).toBe(10)
    expect(second.payment.method).toBe('CASH')

    // The member's borrowing block and total count only what is still owed.
    const user = ok(await lib.get(`/users/${m.id}`, lib.admin))
    expect(user.outstandingFines).toBe(10)

    const last = ok(await lib.post(`/fines/${fine.id}/pay`, lib.admin, {}))
    expect(last.payment.amount).toBe(10)
    expect(last.fine).toMatchObject({ status: 'PAID', balance: 0, paidAmount: 10.3, resolvedByName: 'Admin' })
    ok(await lib.post(`/fines/${fine.id}/pay`, lib.admin, {}), 409)

    const detail = ok(await lib.get(`/fines/${fine.id}`, lib.admin))
    expect(detail.payments.map((p: { amount: number }) => p.amount)).toEqual([0.1, 0.2, 10])
    expect(ok(await lib.get(`/payments?memberId=${m.id}`, lib.admin)).totalElements).toBe(3)

    // A member can open receipts for their own payments, and nobody else's.
    ok(await lib.get(`/payments/${first.payment.id}`, m.token))
    const other = await lib.newMember('Bina')
    ok(await lib.get(`/payments/${first.payment.id}`, other.token), 404)
    expect(ok(await lib.get('/me/payments', m.token))).toHaveLength(3)
    expect(ok(await lib.get('/me/payments', other.token))).toHaveLength(0)
  })

  it('refuses overpayment, negative or zero amounts, and unknown methods', async () => {
    const m = await lib.newMember('Asha')
    const fine = await charge(m.id, 5)
    expect(ok(await lib.post(`/fines/${fine.id}/pay`, lib.admin, { amount: 5.01 }), 400).fieldErrors.amount).toContain('5.00')
    expect(ok(await lib.post(`/fines/${fine.id}/pay`, lib.admin, { amount: -1 }), 400).fieldErrors.amount).toBeTruthy()
    expect(ok(await lib.post(`/fines/${fine.id}/pay`, lib.admin, { amount: 0 }), 400).fieldErrors.amount).toBeTruthy()
    ok(await lib.post(`/fines/${fine.id}/pay`, lib.admin, { amount: 1.005 }), 400)
    ok(await lib.post(`/fines/${fine.id}/pay`, lib.admin, { method: 'CHEQUE' }), 400)
    expect(ok(await lib.get(`/fines/${fine.id}`, lib.admin)).payments).toEqual([])
    ok(await lib.post(`/fines/${fine.id}/pay`, m.token, {}), 403)
  })

  it('takes a payment once even when the same request arrives twice', async () => {
    const m = await lib.newMember('Asha')
    const fine = await charge(m.id, 8)
    const a = ok(await lib.post(`/fines/${fine.id}/pay`, lib.admin, { amount: 3, requestKey: 'desk-1-abc' }))
    const b = ok(await lib.post(`/fines/${fine.id}/pay`, lib.admin, { amount: 3, requestKey: 'desk-1-abc' }))
    expect(b.payment.id).toBe(a.payment.id)
    expect(b.fine.balance).toBe(5)
    // Sent at the same moment, still only one payment.
    const [c, d] = await Promise.all([
      lib.post(`/fines/${fine.id}/pay`, lib.admin, { amount: 5, requestKey: 'desk-2-xyz' }),
      lib.post(`/fines/${fine.id}/pay`, lib.admin, { amount: 5, requestKey: 'desk-2-xyz' }),
    ])
    expect(ok(c).payment.id).toBe(ok(d).payment.id)
    expect(ok(await lib.get(`/fines/${fine.id}`, lib.admin)).payments).toHaveLength(2)
    expect(ok(await lib.get(`/fines/${fine.id}`, lib.admin)).fine.status).toBe('PAID')

    const other = await charge(m.id, 2)
    ok(await lib.post(`/fines/${other.id}/pay`, lib.admin, { requestKey: 'desk-1-abc' }), 409)
  })

  it('waives what is left, but never on a staff member’s own account', async () => {
    const m = await lib.newMember('Asha')
    const fine = await charge(m.id, 6)
    ok(await lib.post(`/fines/${fine.id}/pay`, lib.admin, { amount: 2 }))
    const waived = ok(await lib.post(`/fines/${fine.id}/waive`, lib.admin, { note: 'Hardship' }))
    expect(waived).toMatchObject({ status: 'WAIVED', balance: 0, paidAmount: 2, note: 'Hardship', resolvedByName: 'Admin' })
    ok(await lib.post(`/fines/${fine.id}/waive`, lib.admin, {}), 409)
    ok(await lib.post(`/fines/${fine.id}/pay`, lib.admin, {}), 409)

    const ravi = ok(await lib.post('/users', lib.admin, { fullName: 'Ravi Desk', email: 'ravi@test.local', password: 'password1', role: 'LIBRARIAN' }), 201)
    const raviToken = await lib.login('ravi@test.local', 'password1')
    ok(await lib.post('/fines', raviToken, { memberId: ravi.id, amount: 1, reason: 'OTHER' }), 403)
    const own = await charge(ravi.id, 4)
    expect(ok(await lib.post(`/fines/${own.id}/waive`, raviToken, { note: 'Mine' }), 403).message).toContain('Another staff member')
    ok(await lib.post(`/fines/${own.id}/waive`, lib.admin, { note: 'Approved by admin' }))

    const log = ok(await lib.get(`/users/${m.id}/activity`, lib.admin)).map((a: { details: string }) => a.details)
    expect(log.join('\n')).toContain('waived 4.00')
    expect(log.join('\n')).toContain('part payment of 2.00')
  })

  it('sums what is owed now and what was charged, collected and waived in a period', async () => {
    const m = await lib.newMember('Asha')
    const old = await charge(m.id, 7, 'OVERDUE')
    ok(await lib.post(`/fines/${old.id}/pay`, lib.admin, {}))
    lib.now += 40 * DAY
    const lost = await charge(m.id, 20, 'LOST')
    const late = await charge(m.id, 3, 'OVERDUE')
    const other = await charge(m.id, 5, 'DAMAGE')
    ok(await lib.post(`/fines/${lost.id}/pay`, lib.admin, { amount: 12.5 }))
    ok(await lib.post(`/fines/${other.id}/waive`, lib.admin, {}))

    const s = ok(await lib.get('/fines/summary', lib.admin))
    expect(s.outstanding).toEqual({ count: 2, amount: 10.5 })
    expect(s).toMatchObject({ partlyPaid: 1, outstandingOverdue: 3, outstandingLost: 7.5, outstandingOther: 0, paidInFull: 0 })
    // The first payment was 40 days ago, outside the default 30 days.
    expect(s.collected).toEqual({ count: 1, amount: 12.5 })
    expect(s.charged).toEqual({ count: 3, amount: 28 })
    expect(s.waived).toEqual({ count: 1, amount: 5 })

    const today = new Date(lib.now).toISOString().slice(0, 10)
    const wide = ok(await lib.get(`/fines/summary?from=2026-01-01&to=${today}`, lib.admin))
    expect(wide.collected).toEqual({ count: 2, amount: 19.5 })
    expect(wide.paidInFull).toBe(1)
    ok(await lib.get('/fines/summary?from=2026-13-01', lib.admin), 400)
    ok(await lib.get('/fines/summary', m.token), 403)
    void late
  })

  it('searches, filters and sorts the fines list', async () => {
    const asha = await lib.newMember('Asha')
    const bina = await lib.newMember('Bina')
    await charge(asha.id, 2, 'OVERDUE')
    lib.now += 1000
    await charge(bina.id, 9, 'LOST', 'Left on a train')
    lib.now += 1000
    await charge(bina.id, 4, 'DAMAGE')

    const names = async (query: string) =>
      ok(await lib.get(`/fines?${query}`, lib.admin)).content.map((f: { memberName: string; amount: number }) => `${f.memberName} ${f.amount}`)
    expect(await names('q=bina')).toEqual(['Bina 4', 'Bina 9'])
    expect(await names('q=train')).toEqual(['Bina 9'])
    expect(await names(`q=${bina.card}`)).toHaveLength(2)
    expect(await names('reason=OVERDUE')).toEqual(['Asha 2'])
    expect(await names('sort=largest')).toEqual(['Bina 9', 'Bina 4', 'Asha 2'])
    expect(await names('sort=oldest')).toEqual(['Asha 2', 'Bina 9', 'Bina 4'])
    expect(ok(await lib.get('/fines?q=%25', lib.admin)).totalElements).toBe(0)
    ok(await lib.get('/fines?sort=random', lib.admin), 400)
    ok(await lib.get('/fines?reason=PARKING', lib.admin), 400)
  })
})
