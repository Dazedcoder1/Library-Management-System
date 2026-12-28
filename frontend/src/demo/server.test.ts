import { demoFetch, rCsvCell, reloadDemo, resetDemo } from './server'
import seed from './seed.json'
import freeBooks from './free-books.json'

const TITLES = seed.books.length + freeBooks.books.length
/** The free books come after the sample books, in the order of free-books.json. */
const FIRST_FREE = Math.max(...seed.books.map((b) => b.id)) + 1
const freeBook = (n = 0) => ({ id: FIRST_FREE + n })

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
    expect(dash.body.totals.titles).toBe(TITLES)
    expect(freeBooks.books.length).toBeGreaterThan(900)
    expect(dash.body.loansByDay).toHaveLength(30)
  })

  it('links the free Project Gutenberg books to their online edition', async () => {
    const free = freeBook()
    const res = await call('GET', `/books/${free.id}`)
    expect(res.body.readUrl).toBe(`https://www.gutenberg.org/ebooks/${freeBooks.books[0][0]}`)
    expect(res.body.publisher).toBe('Project Gutenberg')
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

  it('previews a renewal with every reason it is refused, as the server does', async () => {
    const admin = await login('admin@library.local', 'admin123')
    const reg = await call('POST', '/auth/register', undefined, { fullName: 'Asha', email: 'asha@test.local', password: 'password1' })
    const other = await call('POST', '/auth/register', undefined, { fullName: 'Kabir', email: 'kabir@test.local', password: 'password1' })
    const book = await call('POST', '/books', admin, { title: 'Renew Book', authors: 'Someone', copies: 1 })
    const loan = await call('POST', '/loans/checkout', admin, { cardNumber: reg.body.user.cardNumber, barcode: book.body.copies[0].barcode })

    const ok = await call('GET', `/loans/${loan.body.id}/renewal`, reg.body.token)
    expect(ok.body).toMatchObject({ eligible: true, problems: [], renewalsLeft: 2, waitingHolds: 0 })
    expect(Date.parse(ok.body.newDueAt) - Date.parse(loan.body.dueAt)).toBe(ok.body.renewalDays * 24 * 3600_000)
    expect((await call('GET', `/loans/${loan.body.id}/renewal`, other.body.token)).status).toBe(404)

    expect((await call('POST', `/loans/${loan.body.id}/renew`, admin)).status).toBe(200)
    await call('POST', '/holds', other.body.token, { bookId: book.body.id })
    await call('POST', '/fines', admin, { memberId: reg.body.user.id, amount: 100, reason: 'OTHER' })
    const blocked = await call('GET', `/loans/${loan.body.id}/renewal`, reg.body.token)
    expect(blocked.body.eligible).toBe(false)
    expect(blocked.body.waitingHolds).toBe(1)
    expect(blocked.body.problems).toHaveLength(2)
    expect(blocked.body.problems[0]).toContain('waiting')
    expect(blocked.body.problems[1]).toContain('unpaid fines')
    expect(blocked.body.loan).toMatchObject({ canRenew: false, renewBlockedReason: blocked.body.problems[0] })
    expect((await call('POST', `/loans/${loan.body.id}/renew`, reg.body.token)).body.message).toBe(blocked.body.problems[0])

    const detail = await call('GET', `/loans/${loan.body.id}`, admin)
    expect(detail.body.renewalHistory[0]).toMatchObject({ renewedByName: 'Library Admin', byMember: false })
  })

  it('previews issues and returns at the desk, keeps who did what, and takes damaged copies off the shelf', async () => {
    const admin = await login('admin@library.local', 'admin123')
    const reg = await call('POST', '/auth/register', undefined, { fullName: 'Asha', email: 'asha@test.local', password: 'password1' })
    const card = reg.body.user.cardNumber
    const book = await call('POST', '/books', admin, { title: 'Desk Book', authors: 'Someone', copies: 2 })
    const [first, second] = book.body.copies.map((c: { barcode: string }) => c.barcode)

    const preview = await call('POST', '/loans/checkout/preview', admin, { cardNumber: card, barcode: first })
    expect(preview.status).toBe(200)
    expect(preview.body.problems).toEqual([])
    expect(preview.body.member.fullName).toBe('Asha')
    expect(preview.body.copy.bookTitle).toBe('Desk Book')
    expect((await call('POST', '/loans/checkout/preview', reg.body.token, { cardNumber: card, barcode: first })).status).toBe(403)

    const loan = await call('POST', '/loans/checkout', admin, { cardNumber: card, barcode: first })
    expect(loan.body.issuedByName).toBe('Library Admin')
    const twice = await call('POST', '/loans/checkout/preview', admin, { cardNumber: card, barcode: second })
    expect(twice.body.problems).toEqual(['Asha already has a copy of this book on loan.'])
    expect((await call('POST', '/loans/checkout', admin, { cardNumber: card, barcode: second })).status).toBe(409)

    expect((await call('POST', `/loans/${loan.body.id}/renew`, reg.body.token)).status).toBe(200)
    const back = await call('POST', '/loans/return/preview', admin, { barcode: first })
    expect(back.body).toMatchObject({ daysLate: 0, overdueFine: 0, nextInLine: null })
    expect(back.body.loan.id).toBe(loan.body.id)

    expect((await call('POST', `/loans/${loan.body.id}/return`, admin, { condition: 'GOOD', damageCharge: 3 })).status).toBe(400)
    const ret = await call('POST', `/loans/${loan.body.id}/return`, admin, { condition: 'DAMAGED', damageCharge: 40, note: 'Torn cover' })
    expect(ret.status).toBe(200)
    expect(ret.body.loan).toMatchObject({ returnCondition: 'DAMAGED', returnedByName: 'Library Admin' })
    expect(ret.body.damageFine).toMatchObject({ amount: 40, reason: 'DAMAGE', note: 'Torn cover' })
    const after = await call('GET', `/books/${book.body.id}`)
    expect(after.body.copies.find((c: { barcode: string }) => c.barcode === first).status).toBe('DAMAGED')
    expect((await call('POST', '/loans/return/preview', admin, { barcode: first })).body.message).toBe("This copy isn't on loan.")

    const detail = await call('GET', `/loans/${loan.body.id}`, reg.body.token)
    expect(detail.body.renewalHistory).toHaveLength(1)
    expect(detail.body.renewalHistory[0]).toMatchObject({ renewedByName: 'Asha', byMember: true })
    expect(detail.body.fines).toHaveLength(1)
    const ref = `TX-${String(loan.body.id).padStart(6, '0')}`
    const found = await call('GET', `/loans?status=ALL&q=${ref}`, admin)
    expect(found.body.content.map((l: { id: number }) => l.id)).toEqual([loan.body.id])
  })

  it('filters the transaction history the same way the server does', async () => {
    const admin = await login('admin@library.local', 'admin123')
    const reg = await call('POST', '/auth/register', undefined, { fullName: 'Asha', email: 'asha@test.local', password: 'password1' })
    const book = await call('POST', '/books', admin, { title: 'History Book', authors: 'Someone', copies: 1 })
    const loan = await call('POST', '/loans/checkout', admin, { cardNumber: reg.body.user.cardNumber, barcode: book.body.copies[0].barcode })
    await call('POST', `/loans/${loan.body.id}/return`, admin, { condition: 'DAMAGED' })
    const ids = (r: { body: { content: { id: number }[] } }) => r.body.content.map((l) => l.id)

    const librarians = await call('GET', '/loans/librarians', admin)
    expect(librarians.body).toEqual([{ id: expect.any(Number), fullName: 'Library Admin' }])
    expect((await call('GET', '/loans/librarians', reg.body.token)).status).toBe(403)
    const adminId = librarians.body[0].id

    expect(ids(await call('GET', `/loans?status=ALL&bookId=${book.body.id}`, admin))).toEqual([loan.body.id])
    expect(ids(await call('GET', `/loans?status=ALL&librarianId=${adminId}&condition=DAMAGED`, admin))).toEqual([loan.body.id])
    expect(ids(await call('GET', `/loans?status=ALL&memberId=${reg.body.user.id}&condition=GOOD`, admin))).toEqual([])
    const today = new Date()
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).toISOString()
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).toISOString()
    expect(ids(await call('GET', `/loans?status=ALL&bookId=${book.body.id}&dates=returned&from=${start}&to=${tomorrow}`, admin))).toEqual([loan.body.id])
    expect(ids(await call('GET', `/loans?status=ALL&bookId=${book.body.id}&to=${start}`, admin))).toEqual([])
    expect((await call('GET', '/loans?status=ALL&size=1', admin)).body.size).toBe(1)

    expect((await call('GET', '/loans?status=ALL&condition=soggy', admin)).status).toBe(400)
    expect((await call('GET', '/loans?status=ALL&dates=lent', admin)).status).toBe(400)
    expect((await call('GET', '/loans?status=ALL&from=yesterday', admin)).status).toBe(400)
    expect((await call('GET', `/loans?status=ALL&from=${tomorrow}&to=${start}`, admin)).status).toBe(400)
  })

  it('gives the dashboard chart figures by range and genre, and a filtered activity feed with links', async () => {
    const admin = await login('admin@library.local', 'admin123')
    const reg = await call('POST', '/auth/register', undefined, { fullName: 'Asha', email: 'asha@test.local', password: 'password1' })
    const book = await call('POST', '/books', admin, { title: 'Chart Book', authors: 'Someone', genre: 'Demo Charts', copies: 2 })
    await call('POST', '/loans/checkout', admin, { cardNumber: reg.body.user.cardNumber, barcode: book.body.copies[0].barcode })

    const all = await call('GET', '/dashboard/analytics', admin)
    expect(all.status).toBe(200)
    expect(all.body.days).toHaveLength(30)
    expect(all.body.months).toHaveLength(12)
    expect(all.body.inventory.map((s: { status: string }) => s.status)).toEqual(['AVAILABLE', 'ON_LOAN', 'ON_HOLD_SHELF', 'DAMAGED', 'LOST', 'WITHDRAWN'])
    expect(all.body.summary.newMembers).toBeGreaterThanOrEqual(1)

    const poetry = await call('GET', '/dashboard/analytics?genre=Demo%20Charts', admin)
    expect(poetry.body.genre).toBe('Demo Charts')
    expect(poetry.body.summary.checkouts).toBe(1)
    expect(poetry.body.popularBooks).toEqual([expect.objectContaining({ bookId: book.body.id, loans: 1 })])
    expect(poetry.body.activeMembers).toEqual([{ memberId: reg.body.user.id, name: 'Asha', loans: 1 }])
    expect(poetry.body.genres.find((g: { genre: string }) => g.genre === 'Demo Charts')).toEqual({ genre: 'Demo Charts', titles: 1, checkouts: 1 })

    const week = await call('GET', `/dashboard/analytics?from=${all.body.days[23].date}&to=${all.body.to}`, admin)
    expect(week.body.days).toHaveLength(7)
    expect((await call('GET', '/dashboard/analytics?from=2026-02-01&to=2026-01-01', admin)).status).toBe(400)
    expect((await call('GET', '/dashboard/analytics?from=junk', admin)).status).toBe(400)

    const loans = await call('GET', '/dashboard/activity?category=circulation', admin)
    expect(loans.body[0]).toMatchObject({ action: 'CHECKOUT', entityType: 'BOOK', entityId: book.body.id })
    const members = await call('GET', '/dashboard/activity?category=members', admin)
    expect(members.body.every((a: { action: string }) => ['REGISTER', 'MEMBER_ADDED', 'MEMBER_SUSPENDED', 'MEMBER_REACTIVATED'].includes(a.action))).toBe(true)
    expect(members.body[0]).toMatchObject({ entityType: 'MEMBER', entityId: reg.body.user.id })
    expect((await call('GET', '/dashboard/activity?category=toString', admin)).status).toBe(400)

    const member = await login('member@library.local', 'member123')
    expect((await call('GET', '/dashboard/analytics', member)).status).toBe(403)
    expect((await call('GET', '/dashboard/activity', member)).status).toBe(403)
  })

  it('manages members the way the server does: sorting, eligibility, suspension and activity', async () => {
    const admin = await login('admin@library.local', 'admin123')
    const member = await login('member@library.local', 'member123')
    const me = (await call('GET', '/auth/me', member)).body

    const byLoans = (await call('GET', '/users?role=MEMBER&sort=loans&size=100', admin)).body.content
    for (let i = 1; i < byLoans.length; i++) expect(byLoans[i - 1].activeLoans).toBeGreaterThanOrEqual(byLoans[i].activeLoans)
    const withLoans = (await call('GET', '/users?standing=loans&size=100', admin)).body.content
    expect(withLoans.every((u: { activeLoans: number }) => u.activeLoans > 0)).toBe(true)
    expect((await call('GET', '/users?sort=richest', admin)).status).toBe(400)

    const before = (await call('GET', `/users/${me.id}/eligibility`, admin)).body
    expect(before).toMatchObject({ maxActiveLoans: expect.any(Number), activeLoans: me.activeLoans })
    expect((await call('POST', `/users/${me.id}/suspend`, admin, { reason: 'Card reported lost' })).body.status).toBe('SUSPENDED')
    const after = (await call('GET', `/users/${me.id}/eligibility`, admin)).body
    expect(after.canBorrow).toBe(false)
    expect(after.problems[0]).toContain('suspended')
    expect((await call('POST', `/users/${me.id}/suspend`, admin, {})).status).toBe(409)
    expect((await call('POST', `/users/${me.id}/reactivate`, admin, {})).body.status).toBe('ACTIVE')

    const activity = (await call('GET', `/users/${me.id}/activity`, admin)).body
    expect(activity[0].details).toContain('reactivated')
    expect(activity[1].details).toContain('Card reported lost')
    expect((await call('GET', `/users/${me.id}/activity`, member)).status).toBe(403)
  })

  it('manages reservations the way the server does: summary, search, queue order, cancel notices and expiry', async () => {
    const admin = await login('admin@library.local', 'admin123')
    const member = await login('member@library.local', 'member123')
    const summary = (await call('GET', '/holds/summary', admin)).body
    expect(summary.active).toBe(summary.waiting + summary.ready)

    const all = (await call('GET', '/holds?status=ALL&sort=book&size=100', admin)).body.content
    const titles = all.map((h: { bookTitle: string }) => h.bookTitle.toLowerCase())
    expect(titles).toEqual([...titles].sort((a: string, b: string) => a.localeCompare(b)))
    expect((await call('GET', '/holds?sort=random', admin)).status).toBe(400)

    // A free sample book: the hold is ready at once, so staff cancel it with a reason the member is told.
    const book = freeBook(5)
    const placed = (await call('POST', '/holds', member, { bookId: book.id })).body
    expect(placed.status).toBe('READY')
    expect((await call('GET', `/holds?q=${encodeURIComponent(placed.bookTitle)}`, admin)).body.totalElements).toBeGreaterThan(0)
    expect((await call('POST', `/holds/${placed.id}/ready`, admin)).status).toBe(409)
    const cancelled = await call('POST', `/holds/${placed.id}/cancel`, admin, { reason: 'Test reason' })
    expect(cancelled.body.status).toBe('CANCELLED')
    const notes = (await call('GET', '/notifications', member)).body
    expect(notes.some((n: { type: string; message: string }) => n.type === 'HOLD_CANCELLED' && n.message.includes('Test reason'))).toBe(true)

    expect((await call('POST', '/holds/expire', admin)).body).toEqual({ expired: 0 })
    expect((await call('POST', '/holds/expire', member)).status).toBe(403)
  })

  it('takes part payments with receipts, refuses overpayment and repeats, and sums the period', async () => {
    const admin = await login('admin@library.local', 'admin123')
    const member = await login('member@library.local', 'member123')
    const riya = (await call('GET', '/auth/me', member)).body
    const fine = (await call('POST', '/fines', admin, { memberId: riya.id, amount: 10.3, reason: 'DAMAGE', note: 'Demo test' })).body
    expect(fine).toMatchObject({ balance: 10.3, paidAmount: 0, memberCard: riya.cardNumber })
    expect((await call('POST', `/fines/${fine.id}/pay`, admin, { amount: 11 })).status).toBe(400)
    expect((await call('POST', `/fines/${fine.id}/pay`, admin, { amount: -2 })).status).toBe(400)
    const part = (await call('POST', `/fines/${fine.id}/pay`, admin, { amount: 0.3, method: 'CARD', requestKey: 'k1' })).body
    expect(part.fine.balance).toBe(10)
    expect(part.payment).toMatchObject({ amount: 0.3, method: 'CARD', balanceAfter: 10, receivedByName: 'Library Admin' })
    const again = (await call('POST', `/fines/${fine.id}/pay`, admin, { amount: 0.3, requestKey: 'k1' })).body
    expect(again.payment.id).toBe(part.payment.id)
    expect((await call('GET', `/fines/${fine.id}`, admin)).body.payments).toHaveLength(1)
    expect((await call('GET', `/payments/${part.payment.id}`, member)).status).toBe(200)

    const before = (await call('GET', '/fines/summary', admin)).body
    const rest = (await call('POST', `/fines/${fine.id}/pay`, admin, {})).body
    expect(rest.fine).toMatchObject({ status: 'PAID', balance: 0 })
    const after = (await call('GET', '/fines/summary', admin)).body
    expect(after.collected.amount).toBeCloseTo(before.collected.amount + 10, 2)
    expect((await call('GET', `/fines?status=PAID&q=${encodeURIComponent('Demo test')}`, admin)).body.totalElements).toBe(1)
    expect((await call('GET', '/fines?sort=random', admin)).status).toBe(400)

    const librarian = await login('librarian@library.local', 'librarian123')
    const me = (await call('GET', '/auth/me', librarian)).body
    const own = (await call('POST', '/fines', admin, { memberId: me.id, amount: 2, reason: 'OTHER' })).body
    expect((await call('POST', `/fines/${own.id}/waive`, librarian, {})).status).toBe(403)
    expect((await call('POST', `/fines/${own.id}/waive`, admin, { note: 'ok' })).body.status).toBe('WAIVED')
  })

  it('alerts staff about damage, holds and announcements once each, and keeps members out of staff alerts', async () => {
    const admin = await login('admin@library.local', 'admin123')
    const priya = await login('librarian@library.local', 'librarian123')
    const member = await login('member@library.local', 'member123')
    const history = async (token: string, q = '') => (await call('GET', `/notifications/history?size=100${q}`, token)).body.content as { type: string; title: string; message: string }[]

    const copy = (await call('GET', '/copies?q=BC1552501', admin)).body.content[0]
    expect((await call('PATCH', `/copies/${copy.id}`, priya, { status: 'DAMAGED' })).status).toBe(200)
    const damaged = await history(admin, '&category=STAFF_DAMAGED')
    expect(damaged).toHaveLength(1)
    expect(damaged[0].message).toContain('BC1552501')
    expect(await history(priya, '&category=STAFF_DAMAGED')).toHaveLength(0)

    expect((await call('POST', '/holds', priya, { bookId: 2, memberId: 4 })).status).toBe(201)
    const req = await history(admin, '&category=STAFF_HOLD_REQUEST')
    expect(req).toHaveLength(1)
    expect(req[0].message).toContain('LIB-621825')
    expect(req[0].message).not.toContain('Aarav')
    expect(await history(priya, '&category=STAFF_HOLD_REQUEST')).toHaveLength(0)
    expect((await history(member)).some((n) => n.type.startsWith('STAFF_'))).toBe(false)

    const counts = (await call('GET', '/notifications/counts', admin)).body
    expect(counts.byType.STAFF_HOLD_REQUEST).toBe(1)
    expect((await call('POST', '/notifications/read-all?category=STAFF_HOLD_REQUEST', admin)).status).toBe(204)
    expect((await call('GET', '/notifications/counts', admin)).body.byType.STAFF_HOLD_REQUEST).toBeUndefined()
    expect((await call('GET', '/notifications/history?category=NOPE', priya)).status).toBe(400)

    expect((await call('POST', '/staff/announcements', priya, { title: 'Hi', message: 'Hello' })).status).toBe(403)
    expect((await call('POST', '/staff/announcements', admin, { title: '', message: '' })).status).toBe(400)
    expect((await call('POST', '/staff/announcements', admin, { title: 'Stocktake', message: 'Friday at 4' })).body.sent).toBe(2)
    expect((await history(priya, '&category=STAFF_ANNOUNCE'))[0].title).toBe('Stocktake')
  })

  it('keeps each staff member\'s preferences, and stops the alerts they turned off', async () => {
    const admin = await login('admin@library.local', 'admin123')
    const priya = await login('librarian@library.local', 'librarian123')
    const member = await login('member@library.local', 'member123')
    expect((await call('GET', '/me/preferences', priya)).body.tableDensity).toBe('comfortable')
    const saved = (await call('PUT', '/me/preferences', priya, { tableDensity: 'compact', mutedAlerts: ['STAFF_DAMAGED'] })).body
    expect(saved).toMatchObject({ tableDensity: 'compact', mutedAlerts: ['STAFF_DAMAGED'], catalogueView: 'grid' })
    expect((await call('PUT', '/me/preferences', priya, { mutedAlerts: ['STAFF_ANNOUNCE'] })).status).toBe(400)
    expect((await call('PUT', '/me/preferences', priya, { tableDensity: 'tiny' })).status).toBe(400)
    expect((await call('GET', '/me/preferences', member)).status).toBe(403)

    const copy = (await call('GET', '/copies?q=BC1552501', priya)).body.content[0]
    expect((await call('PATCH', `/copies/${copy.id}`, admin, { status: 'DAMAGED' })).status).toBe(200)
    const kinds = (await call('GET', '/notifications/history', priya)).body.content.map((n: { type: string }) => n.type)
    expect(kinds).not.toContain('STAFF_DAMAGED')
  })

  it('builds the four reports the way the server does, and exports a table as CSV with formulas made plain', async () => {
    const admin = await login('admin@library.local', 'admin123')
    const member = await login('member@library.local', 'member123')
    for (const kind of ['circulation', 'inventory', 'members', 'financial']) {
      const r = (await call('GET', `/reports/${kind}`, admin)).body
      expect(r.kind).toBe(kind)
      expect(r.figures.length).toBeGreaterThan(0)
      expect(r.tables.length).toBeGreaterThan(0)
      for (const t of r.tables) for (const row of t.rows) for (const c of t.columns) expect(c.key in row).toBe(true)
    }
    const circ = (await call('GET', '/reports/circulation?group=week', admin)).body
    const checkouts = circ.figures.find((f: { label: string }) => f.label === 'Checkouts').value
    expect(circ.tables[0].rows.reduce((a: number, r: { checkouts: number }) => a + r.checkouts, 0)).toBe(checkouts)
    expect(JSON.stringify((await call('GET', '/reports/members', admin)).body)).not.toContain('Riya')

    const csv = await demoFetch('/api/reports/inventory?format=csv&table=availability', { headers: { Authorization: `Bearer ${admin}` } })
    expect(csv.status).toBe(200)
    expect((await csv.text()).split('\r\n')[0]).toBe('Status,Copies,Share')
    expect(rCsvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
    expect(rCsvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(rCsvCell(-2)).toBe('-2')
    expect((await call('GET', '/reports/inventory', member)).status).toBe(403)
    expect((await call('GET', '/reports/payroll', admin)).status).toBe(404)
    expect((await call('GET', '/reports/inventory?from=2026-13-01', admin)).status).toBe(400)
  })

  it('looks up an ISBN from the browser and points out a book already saved under it', async () => {
    const asked: string[] = []
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = String(input)
      asked.push(url)
      if (url.startsWith('https://openlibrary.org/api/books')) {
        return new Response(JSON.stringify({ 'ISBN:0441172717': { title: 'Dune', authors: [{ name: 'Frank Herbert' }], publish_date: '1990', number_of_pages: 535 } }))
      }
      if (url.startsWith('https://openlibrary.org/isbn/')) return new Response(JSON.stringify({ languages: [{ key: '/languages/eng' }] }))
      return new Response(null, { status: 404 })
    })
    try {
      const admin = await login('admin@library.local', 'admin123')
      const found = await call('GET', '/isbn/0441172717', admin)
      expect(found.status).toBe(200)
      expect(found.body).toMatchObject({ isbn: '0441172717', found: true, existing: { title: 'Dune' } })
      expect(found.body.metadata).toMatchObject({ title: 'Dune', authors: 'Frank Herbert', publishedYear: 1990, pages: 535, language: 'English' })
      expect((await call('GET', '/isbn/0441172718', admin)).status).toBe(400)
      const member = await login('member@library.local', 'member123')
      expect((await call('GET', '/isbn/0441172717', member)).status).toBe(403)
      expect(asked.filter((u) => u.includes('openlibrary')).length).toBe(2)

      // The same book under its ISBN-10 is a duplicate of the ISBN-13 already saved.
      const dup = await call('POST', '/books', admin, { title: 'Dune again', authors: 'Frank Herbert', isbn: '0-441-17271-7' })
      expect(dup.status).toBe(409)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('manages copies the way the server does: summary, filters, bulk changes and history', async () => {
    const admin = await login('admin@library.local', 'admin123')
    const summary = (await call('GET', '/inventory/summary', admin)).body
    expect(summary.titles).toBe(TITLES)
    expect(summary.copies).toBe(Object.values(summary.byStatus as Record<string, number>).reduce((a, b) => a + b, 0))

    const list = (await call('GET', '/copies?q=dune&size=5', admin)).body
    expect(list.content.length).toBeGreaterThan(0)
    expect(list.content[0]).toMatchObject({ bookTitle: 'Dune', condition: 'GOOD' })
    expect((await call('GET', '/copies?sort=nope', admin)).status).toBe(400)
    expect((await call('GET', '/copies', undefined)).status).toBe(401)

    const free = list.content.filter((c: { status: string }) => c.status !== 'ON_LOAN').map((c: { id: number }) => c.id)
    const changed = await call('POST', '/copies/bulk', admin, { ids: free, shelfLocation: 'Z-9', condition: 'FAIR' })
    expect(changed.body.updated).toBe(free.length)
    expect((await call('GET', '/copies?shelf=z-9&condition=FAIR', admin)).body.totalElements).toBe(free.length)
    expect((await call('POST', '/copies/bulk', admin, { ids: free })).status).toBe(400)

    const onLoan = (await call('GET', '/copies?status=ON_LOAN&size=1', admin)).body.content[0]
    const refused = await call('POST', '/copies/bulk', admin, { ids: [onLoan.id], status: 'WITHDRAWN' })
    expect(refused.status).toBe(409)
    expect(refused.body.message).toContain(onLoan.barcode)
    expect((await call('GET', `/copies/${onLoan.id}/loans`, admin)).body.some((l: { status: string }) => l.status === 'ACTIVE')).toBe(true)

    expect((await call('GET', '/inventory/summary', admin)).body.titles).toBe(TITLES)
    // It goes through every one of the demo's twenty thousand copies several times.
  }, 20_000)

  it('keeps changes across a reload of the data', async () => {
    const reg = await call('POST', '/auth/register', undefined, { fullName: 'Asha', email: 'asha@test.local', password: 'password1' })
    expect(reg.status).toBe(201)
    expect((await call('POST', '/auth/register', undefined, { fullName: 'A', email: 'ASHA@test.local', password: 'password1' })).status).toBe(409)
    expect(localStorage.getItem('shelfwise.demo.v4')).toContain('asha@test.local')
  })

  it('keeps changes to the free books small in storage and brings them back on reload', async () => {
    const admin = await login('admin@library.local', 'admin123')
    const ids = [freeBook(0).id, freeBook(1).id]
    expect((await call('POST', '/admin/books/bulk', admin, { ids, action: 'SET_GENRE', genre: 'Staff Picks' })).body.done).toBe(2)
    const gone = freeBook(2).id
    expect((await call('DELETE', `/books/${gone}`, admin)).status).toBe(204)
    expect(localStorage.getItem('shelfwise.demo.v4')!.length).toBeLessThan(200_000)

    reloadDemo()
    expect((await call('GET', `/books/${ids[0]}`)).body.genre).toBe('Staff Picks')
    expect((await call('GET', `/books/${gone}`)).status).toBe(404)
    expect((await call('GET', '/dashboard', admin)).body.totals.titles).toBe(TITLES - 1)
    const available = await call('GET', '/books?available=true&size=1')
    expect(available.body.totalElements).toBeGreaterThan(900)
  })

  it('keeps each reader’s place, finished books and saved books', async () => {
    const free = freeBook()
    const reg = await call('POST', '/auth/register', undefined, { fullName: 'Ravi Kumar', email: 'ravi@example.com', password: 'longpassword' })
    const token = reg.body.token as string
    expect((await call('GET', `/books/${free.id}`, token)).body).toMatchObject({ readable: true, favorite: false, myProgress: null })

    const saved = await call('PUT', `/me/reading/${free.id}`, token, { position: 1200, percent: 40 })
    expect(saved.body).toMatchObject({ bookId: free.id, position: 1200, percent: 40, finishedAt: null })
    expect((await call('PUT', `/me/reading/${free.id}`, token, { position: 1, percent: 140 })).status).toBe(400)
    await call('PUT', `/me/reading/${free.id}`, token, { position: 90000, percent: 99 })
    const mine = await call('GET', '/me/reading', token)
    expect(mine.body).toHaveLength(1)
    expect(mine.body[0].finishedAt).not.toBeNull()

    expect((await call('PUT', `/books/${free.id}/favorite`, token)).status).toBe(204)
    expect((await call('GET', '/me/favorites', token)).body.map((b: { id: number }) => b.id)).toEqual([free.id])
    expect((await call('GET', `/books/${free.id}`, token)).body).toMatchObject({ favorite: true, myProgress: 99 })

    await call('PUT', '/me/goal', token, { goal: 12 })
    expect((await call('GET', '/me/stats', token)).body).toMatchObject({ readingGoal: 12, finishedThisYear: 1, finishedTotal: 1, inProgress: 0, saved: 1 })
    expect((await call('PUT', '/me/goal', token, { goal: 0 })).status).toBe(400)
  })

  it('lets the admin close sign-ups, turn off reading and post an announcement', async () => {
    const admin = await login('admin@library.local', 'admin123')
    const settings = (await call('GET', '/settings')).body
    const res = await call('PUT', '/settings', admin, { ...settings, announcement: 'Closed on Monday', allowRegistration: false, readerEnabled: false })
    expect(res.body).toMatchObject({ announcement: 'Closed on Monday', allowRegistration: false, readerEnabled: false })
    const reg = await call('POST', '/auth/register', undefined, { fullName: 'Late Comer', email: 'late@example.com', password: 'longpassword' })
    expect(reg.status).toBe(403)
    const free = freeBook()
    expect((await call('GET', `/books/${free.id}`)).body.readable).toBe(false)
    expect((await call('GET', `/books/${free.id}/text`)).status).toBe(403)
  })

  it('gives the admin portal its overview, bulk tools, moderation and password resets', async () => {
    const admin = await login('admin@library.local', 'admin123')
    const librarian = await login('librarian@library.local', 'librarian123')
    expect((await call('GET', '/admin/overview', librarian)).status).toBe(403)

    const overview = (await call('GET', '/admin/overview', admin)).body
    expect(overview.books.titles).toBe(TITLES)
    expect(overview.signupsByDay).toHaveLength(30)
    expect(overview.mostRead.length).toBeGreaterThan(0)

    const free = [0, 1, 2].map((n) => freeBook(n).id)
    const bulk = await call('POST', '/admin/books/bulk', admin, { ids: free, action: 'SET_GENRE', genre: 'Staff Picks' })
    expect(bulk.body).toMatchObject({ done: 3, skipped: 0 })
    expect((await call('GET', `/books/${free[0]}`)).body.genre).toBe('Staff Picks')
    expect((await call('POST', '/admin/books/bulk', admin, { ids: [], action: 'DELETE' })).status).toBe(400)

    const reviews = (await call('GET', '/admin/reviews?size=50', admin)).body
    expect(reviews.totalElements).toBeGreaterThan(0)
    expect((await call('DELETE', `/reviews/${reviews.content[0].id}`, admin)).status).toBe(204)

    const members = (await call('GET', '/users?role=MEMBER', admin)).body.content
    const member = members[0]
    expect((await call('POST', `/admin/users/${member.id}/password`, admin, { newPassword: 'brand-new-pass' })).status).toBe(204)
    expect((await call('POST', '/auth/login', undefined, { email: member.email, password: 'brand-new-pass' })).status).toBe(200)

    const log = (await call('GET', '/admin/activity?action=PASSWORD_RESET', admin)).body
    expect(log.content[0].details).toContain(member.fullName)
  })

  it('answers the demo librarian by matching words, and says so', async () => {
    expect((await call('GET', '/librarian')).body).toEqual({ enabled: true, dailyLimit: null, keywordsOnly: true })
    expect((await call('POST', '/librarian', undefined, { messages: [{ role: 'user', text: 'Andy Weir' }] })).status).toBe(401)
    const token = await login('member@library.local', 'member123')
    const res = await call('POST', '/librarian', token, { messages: [{ role: 'user', text: 'something by Andy Weir please' }] })
    expect(res.status).toBe(200)
    expect(res.body.books.map((b: { title: string }) => b.title)).toEqual(expect.arrayContaining(['Project Hail Mary', 'The Martian']))
    const none = await call('POST', '/librarian', token, { messages: [{ role: 'user', text: 'qqqqzz' }] })
    expect(none.body.books).toEqual([])
  })
})
