import { demoFetch, resetDemo } from './server'
import seed from './seed.json'

async function call(method: string, path: string, token?: string, body?: unknown) {
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await demoFetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null }
}

async function login(email: string, password: string) {
  const res = await call('POST', '/auth/login', undefined, { email, password })
  expect(res.status).toBe(200)
  return res.body.token as string
}

describe('demo server', () => {
  beforeEach(() => {
    localStorage.clear()
    resetDemo()
  })

  it('serves the sample catalogue and dashboard', async () => {
    const books = await call('GET', '/books?q=andy%20weir&sort=title')
    expect(books.body.content.map((b: { title: string }) => b.title)).toEqual(['Project Hail Mary', 'The Martian'])
    const admin = await login('admin@library.local', 'admin123')
    const dash = await call('GET', '/dashboard', admin)
    expect(dash.body.totals.titles).toBe(seed.books.length)
    expect(seed.books.length).toBeGreaterThan(900)
    expect(dash.body.loansByDay).toHaveLength(30)
  })

  it('links the free Project Gutenberg books to their online edition', async () => {
    const free = seed.books.find((b) => b.publisher === 'Project Gutenberg')!
    const res = await call('GET', `/books/${free.id}`)
    expect(res.body.readUrl).toMatch(/^https:\/\/www\.gutenberg\.org\/ebooks\/\d+$/)
    expect(res.body.copies.length).toBeGreaterThan(0)
  })

  it('applies the same permission rules as the server', async () => {
    expect((await call('GET', '/loans')).status).toBe(401)
    expect((await call('POST', '/auth/login', undefined, { email: 'admin@library.local', password: 'nope' })).status).toBe(401)
    const member = await login('member@library.local', 'member123')
    expect((await call('GET', '/dashboard', member)).status).toBe(403)
    expect((await call('GET', '/me/summary', member)).body.holdsReady).toBe(1)
  })

  it('runs a checkout, a hold and a return', async () => {
    const admin = await login('admin@library.local', 'admin123')
    const reg = await call('POST', '/auth/register', undefined, { fullName: 'Asha', email: 'asha@test.local', password: 'password1' })
    expect(reg.status).toBe(201)
    const other = await call('POST', '/auth/register', undefined, { fullName: 'Kabir', email: 'kabir@test.local', password: 'password1' })

    const book = await call('POST', '/books', admin, { title: 'Demo Book', authors: 'Someone', copies: 1 })
    expect(book.status).toBe(201)
    const barcode = book.body.copies[0].barcode

    const loan = await call('POST', '/loans/checkout', admin, { cardNumber: reg.body.user.cardNumber, barcode })
    expect(loan.status).toBe(201)

    const hold = await call('POST', '/holds', other.body.token, { bookId: book.body.id })
    expect(hold.body.status).toBe('WAITING')
    expect((await call('POST', `/loans/${loan.body.id}/renew`, reg.body.token)).status).toBe(409)

    const ret = await call('POST', '/loans/return', admin, { barcode })
    expect(ret.body.holdReadyFor.memberName).toBe('Kabir')
    const taken = await call('POST', '/loans/checkout', admin, { cardNumber: reg.body.user.cardNumber, barcode })
    expect(taken.body.message).toContain('hold shelf for Kabir')
  })

  it('keeps changes across a reload of the data', async () => {
    const reg = await call('POST', '/auth/register', undefined, { fullName: 'Asha', email: 'asha@test.local', password: 'password1' })
    expect(reg.status).toBe(201)
    expect((await call('POST', '/auth/register', undefined, { fullName: 'A', email: 'ASHA@test.local', password: 'password1' })).status).toBe(409)
    expect(localStorage.getItem('shelfwise.demo.v2')).toContain('asha@test.local')
  })
})
