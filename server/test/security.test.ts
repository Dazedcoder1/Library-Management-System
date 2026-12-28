import { describe, expect, it } from 'vitest'
import { quote } from '../src/routes/books'
import { library, ok } from './support'

const MINUTE = 60_000

describe('security', () => {
  const lib = library()

  it('sends safe headers and keeps personal answers out of shared caches', async () => {
    const res = await lib.raw('/api/auth/me', { headers: { Authorization: `Bearer ${lib.admin}` } })
    expect(res.status).toBe(200)
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('x-frame-options')).toBe('DENY')
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(res.headers.get('cache-control')).toBe('no-store')
    const missing = await lib.raw('/api/nothing-here')
    expect(missing.status).toBe(404)
    expect(missing.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('refuses sign-in for a while after ten wrong passwords for one account, then lets the right one in', async () => {
    const asha = await lib.newMember('Asha')
    const me = ok(await lib.get('/auth/me', asha.token))
    for (let i = 0; i < 10; i++) ok(await lib.post('/auth/login', null, { email: me.email, password: 'wrong-password' }), 401)
    const blocked = ok(await lib.post('/auth/login', null, { email: me.email, password: 'password1' }), 429)
    expect(blocked.message).toContain('Too many attempts')
    // Other accounts are not affected.
    const bina = await lib.newMember('Bina')
    ok(await lib.post('/auth/login', null, { email: ok(await lib.get('/auth/me', bina.token)).email, password: 'password1' }))
    lib.advance(16 * MINUTE)
    ok(await lib.post('/auth/login', null, { email: me.email, password: 'password1' }))
    // A success clears the count.
    for (let i = 0; i < 9; i++) ok(await lib.post('/auth/login', null, { email: me.email, password: 'wrong-password' }), 401)
    ok(await lib.post('/auth/login', null, { email: me.email, password: 'password1' }))
    ok(await lib.post('/auth/login', null, { email: me.email, password: 'wrong-password' }), 401)
    ok(await lib.post('/auth/login', null, { email: me.email, password: 'password1' }))
  })

  it('limits new accounts from one network address', async () => {
    const register = (n: number) =>
      lib.raw('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.9, 10.0.0.1' },
        body: JSON.stringify({ fullName: `Person ${n}`, email: `bulk${n}@test.local`, password: 'password1' }),
      })
    for (let i = 0; i < 20; i++) expect((await register(i)).status).toBe(201)
    expect((await register(20)).status).toBe(429)
    lib.advance(61 * MINUTE)
    expect((await register(21)).status).toBe(201)
  })

  it("never shows one member another member's loans, fines, payments, holds or account", async () => {
    const book = await lib.newBook('Dune', 'Frank Herbert', 'Science Fiction', 2)
    const asha = await lib.newMember('Asha')
    const bina = await lib.newMember('Bina')
    const loan = ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: asha.card, barcode: book.copies[0].barcode }), 201)
    const fine = ok(await lib.post('/fines', lib.admin, { memberId: asha.id, amount: 5, reason: 'OTHER' }), 201)
    const paid = ok(await lib.post(`/fines/${fine.id}/pay`, lib.admin, { amount: 2 }))
    const hold = ok(await lib.post('/holds', asha.token, { bookId: (await lib.newBook('Emma', 'Jane Austen', 'Classics', 1)).id }), 201)

    const refused = async (res: Promise<{ status: number }>) => expect([403, 404]).toContain((await res).status)
    await refused(lib.get(`/loans/${loan.id}`, bina.token))
    await refused(lib.get(`/loans/${loan.id}/renewal`, bina.token))
    await refused(lib.post(`/loans/${loan.id}/renew`, bina.token))
    await refused(lib.post(`/loans/${loan.id}/return`, bina.token, {}))
    await refused(lib.post(`/loans/${loan.id}/lost`, bina.token))
    await refused(lib.get(`/fines/${fine.id}`, bina.token))
    await refused(lib.post(`/fines/${fine.id}/pay`, bina.token, { amount: 1 }))
    await refused(lib.get(`/payments/${paid.payment.id}`, bina.token))
    await refused(lib.post(`/holds/${hold.id}/cancel`, bina.token, {}))
    await refused(lib.delete(`/holds/${hold.id}`, bina.token))
    await refused(lib.get(`/users/${asha.id}`, bina.token))
    await refused(lib.get(`/users/${asha.id}/activity`, bina.token))
    await refused(lib.get(`/users/${asha.id}/eligibility`, bina.token))
    await refused(lib.get(`/copies/${book.copies[0].id}/loans`, bina.token))
    await refused(lib.get('/reports/members', bina.token))
    await refused(lib.get('/payments', bina.token))

    // Asha's own records still open for her, and her hold is untouched.
    ok(await lib.get(`/loans/${loan.id}`, asha.token))
    ok(await lib.get(`/payments/${paid.payment.id}`, asha.token))
    expect(ok(await lib.get('/me/holds', asha.token)).map((h: { id: number }) => h.id)).toContain(hold.id)
  })

  it('makes every spreadsheet export safe from formulas, tabs and carriage returns included', () => {
    expect(quote('=SUM(A1)')).toBe("'=SUM(A1)")
    expect(quote('\tcmd')).toBe("'\tcmd")
    expect(quote('\rcmd')).toBe('"\'\rcmd"')
    expect(quote('@me')).toBe("'@me")
    expect(quote('Plain')).toBe('Plain')
  })

  it('refuses a request whose token was tampered with', async () => {
    const asha = await lib.newMember('Asha')
    const [head, body, sig] = asha.token.split('.')
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString())
    const forged = `${head}.${Buffer.from(JSON.stringify({ ...claims, sub: '1' })).toString('base64url')}.${sig}`
    ok(await lib.get('/auth/me', forged), 401)
    ok(await lib.get('/users', forged), 401)
  })
})
