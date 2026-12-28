import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { library, ok } from './support'

/**
 * The website's own description of each answer (frontend/src/api/types.ts), read as plain text: for every
 * interface, the names of its fields and whether each is optional.
 */
function websiteTypes() {
  const src = readFileSync(fileURLToPath(new URL('../../frontend/src/api/types.ts', import.meta.url)), 'utf8')
  const types = new Map<string, { required: Set<string>; all: Set<string>; base?: string }>()
  const re = /export interface (\w+)(?:<\w+>)?(?: extends (\w+))? \{\n([\s\S]*?)\n\}/g
  for (const m of src.matchAll(re)) {
    const required = new Set<string>()
    const all = new Set<string>()
    for (const line of m[3].split('\n')) {
      const f = /^ {2}(\w+)(\?)?:/.exec(line)
      if (!f) continue
      all.add(f[1])
      if (!f[2]) required.add(f[1])
    }
    types.set(m[1], { required, all, base: m[2] })
  }
  for (const t of types.values()) {
    let base = t.base
    while (base) {
      const b = types.get(base)!
      b.required.forEach((k) => t.required.add(k))
      b.all.forEach((k) => t.all.add(k))
      base = b.base
    }
  }
  return types
}

const TYPES = websiteTypes()

/** Checks that an answer has every field the website needs and nothing it doesn't know about. */
function shaped(type: string, value: unknown) {
  const t = TYPES.get(type)
  if (!t) throw new Error(`No type ${type} in the website`)
  expect(value, type).toBeTypeOf('object')
  expect(value, type).not.toBeNull()
  const keys = Object.keys(value as object)
  const missing = [...t.required].filter((k) => !keys.includes(k))
  const extra = keys.filter((k) => !t.all.has(k))
  expect({ type, missing, extra }).toEqual({ type, missing: [], extra: [] })
}

function pageOf(type: string, value: { content: unknown[] }) {
  shaped('Page', value)
  expect(value.content.length, `${type} page is empty`).toBeGreaterThan(0)
  value.content.forEach((v) => shaped(type, v))
}

describe('answers match what the website expects', () => {
  const lib = library()

  it('for every screen of the website', async () => {
    lib.gutenberg.texts.set(84, '*** START OF THE PROJECT GUTENBERG EBOOK X ***\nCHAPTER I.\n\nIt was a dark night.\n*** END OF THE PROJECT GUTENBERG EBOOK X ***')
    shaped('SetupStatus', ok(await lib.get('/auth/setup')))
    const auth = ok(await lib.post('/auth/register', null, { fullName: 'Reader One', email: 'r1@test.local', password: 'password1' }), 201)
    shaped('AuthResponse', auth)
    shaped('User', auth.user)
    const member = auth.token
    shaped('AuthResponse', ok(await lib.post('/auth/login', null, { email: 'r1@test.local', password: 'password1' })))
    shaped('User', ok(await lib.get('/auth/me', member)))
    shaped('User', ok(await lib.put('/auth/me', member, { fullName: 'Reader Uno', phone: '12345' })))

    const book = ok(await lib.post('/books', lib.admin, { title: 'Frankenstein', authors: 'Mary Shelley', genre: 'Horror', copies: 2, readUrl: 'https://www.gutenberg.org/ebooks/84' }), 201)
    shaped('BookDetail', book)
    book.copies.forEach((c: unknown) => shaped('Copy', c))
    const other = await lib.newBook('Dracula', 'Bram Stoker', 'Horror', 1)
    shaped('BookDetail', ok(await lib.put(`/books/${book.id}`, lib.admin, { title: 'Frankenstein', authors: 'Mary Shelley', genre: 'Horror', readUrl: 'https://www.gutenberg.org/ebooks/84' })))
    pageOf('BookSummary', ok(await lib.get('/books')))
    ok(await lib.get(`/books/${other.id}/similar`)).forEach((b: unknown) => shaped('BookSummary', b))
    ok(await lib.post(`/books/${book.id}/copies`, lib.admin, { count: 1 }), 201).forEach((c: unknown) => shaped('Copy', c))
    shaped('Copy', ok(await lib.patch(`/copies/${book.copies[1].id}`, lib.admin, { shelfLocation: 'H-1' })))

    shaped('Review', ok(await lib.post(`/books/${book.id}/reviews`, member, { rating: 4, comment: 'Gripping' })))
    ok(await lib.get(`/books/${book.id}/reviews`, member)).forEach((r: unknown) => shaped('Review', r))
    pageOf('AdminReview', ok(await lib.get('/admin/reviews', lib.admin)))

    const me = auth.user
    shaped('User', ok(await lib.get(`/users/by-card/${me.cardNumber}`, lib.admin)))
    shaped('User', ok(await lib.get(`/users/${me.id}`, lib.admin)))
    shaped('User', ok(await lib.put(`/users/${me.id}`, lib.admin, { fullName: 'Reader One', email: 'r1@test.local', role: 'MEMBER', status: 'ACTIVE' })))
    pageOf('User', ok(await lib.get('/users?q=reader', lib.admin)))

    const issuePreview = ok(await lib.post('/loans/checkout/preview', lib.admin, { cardNumber: me.cardNumber, barcode: book.copies[0].barcode }))
    shaped('CheckoutPreview', issuePreview)
    shaped('CheckoutPreviewMember', issuePreview.member)
    shaped('CheckoutPreviewCopy', issuePreview.copy)
    const loan = ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: me.cardNumber, barcode: book.copies[0].barcode }), 201)
    shaped('Loan', loan)
    const hold = ok(await lib.post('/holds', member, { bookId: other.id }), 201)
    shaped('Hold', hold)
    const second = await lib.newMember('Reader Two')
    shaped('Hold', ok(await lib.post('/holds', second.token, { bookId: book.id }), 201))
    pageOf('Hold', ok(await lib.get('/holds', lib.admin)))
    const renewal = ok(await lib.get(`/loans/${loan.id}/renewal`, member))
    shaped('RenewalPreview', renewal)
    shaped('Loan', renewal.loan)
    shaped('Loan', ok(await lib.post(`/loans/${loan.id}/renew`, member)) ?? null)

    const detail = ok(await lib.get(`/books/${book.id}`, member))
    shaped('BookDetail', detail)
    shaped('Loan', detail.myLoan)
    shaped('Review', detail.myReview)

    lib.advance(40 * 24 * 3600_000)
    pageOf('Loan', ok(await lib.get('/loans?status=OVERDUE', lib.admin)))
    ok(await lib.get('/loans/librarians', lib.admin)).forEach((x: unknown) => shaped('LoanLibrarian', x))
    ok(await lib.get('/me/loans', member)).forEach((l: unknown) => shaped('Loan', l))
    ok(await lib.get('/me/holds', member)).forEach((h: unknown) => shaped('Hold', h))
    shaped('MeSummary', ok(await lib.get('/me/summary', member)))

    const returnPreview = ok(await lib.post('/loans/return/preview', lib.admin, { barcode: book.copies[0].barcode }))
    shaped('ReturnPreview', returnPreview)
    shaped('Loan', returnPreview.loan)
    const returned = ok(await lib.post(`/loans/${loan.id}/return`, lib.admin))
    shaped('ReturnResult', returned)
    shaped('Loan', returned.loan)
    shaped('Fine', returned.fine)
    const loanDetail = ok(await lib.get(`/loans/${loan.id}`, member))
    shaped('LoanDetail', loanDetail)
    expect(loanDetail.renewalHistory.length).toBeGreaterThan(0)
    loanDetail.renewalHistory.forEach((r: unknown) => shaped('LoanRenewal', r))
    loanDetail.fines.forEach((f: unknown) => shaped('Fine', f))
    shaped('Loan', ok(await lib.post(`/holds/${hold.id}/checkout`, lib.admin), 201))
    const lostLoan = ok(await lib.get('/me/loans', member))[0]
    shaped('Loan', ok(await lib.post(`/loans/${lostLoan.id}/lost`, lib.admin)))

    const fine = ok(await lib.post('/fines', lib.admin, { memberId: me.id, amount: 3, reason: 'DAMAGE', note: 'Torn page' }), 201)
    shaped('Fine', fine)
    const part = ok(await lib.post(`/fines/${fine.id}/pay`, lib.admin, { amount: 1, method: 'CARD', reference: 'Slip 1' }))
    shaped('PaymentResult', part)
    shaped('Fine', part.fine)
    shaped('FinePayment', part.payment)
    shaped('PaymentResult', ok(await lib.post(`/fines/${fine.id}/pay`, lib.admin)))
    pageOf('Fine', ok(await lib.get('/fines?status=ALL&sort=largest', lib.admin)))
    ok(await lib.get('/me/fines', member)).forEach((f: unknown) => shaped('Fine', f))
    const fineDetail = ok(await lib.get(`/fines/${fine.id}`, lib.admin))
    shaped('FineDetail', fineDetail)
    fineDetail.payments.forEach((p: unknown) => shaped('FinePayment', p))
    shaped('FineSummary', ok(await lib.get('/fines/summary', lib.admin)))
    for (const kind of ['circulation', 'inventory', 'members', 'financial']) {
      const report = ok(await lib.get(`/reports/${kind}`, lib.admin))
      shaped('Report', report)
      report.figures.forEach((f: unknown) => shaped('ReportFigure', f))
      report.tables.forEach((t: { columns: unknown[] }) => {
        shaped('ReportTable', t)
        t.columns.forEach((c: unknown) => shaped('ReportColumn', c))
      })
    }
    pageOf('FinePayment', ok(await lib.get('/payments', lib.admin)))
    shaped('FinePayment', ok(await lib.get(`/payments/${part.payment.id}`, member)))
    ok(await lib.get('/me/payments', member)).forEach((p: unknown) => shaped('FinePayment', p))
    shaped('Fine', ok(await lib.post(`/fines/${(ok(await lib.post('/fines', lib.admin, { memberId: me.id, amount: 2, reason: 'OTHER' }), 201)).id}/waive`, lib.admin, { note: 'Kind' })))

    const notes = ok(await lib.get('/notifications', second.token))
    notes.forEach((n: unknown) => shaped('AppNotification', n))
    ok(await lib.post(`/notifications/${notes[0].id}/read`, second.token), 204)
    pageOf('AppNotification', ok(await lib.get('/notifications/history', second.token)))
    shaped('NotificationCounts', ok(await lib.get('/notifications/counts', lib.admin)))
    shaped('StaffPreferences', ok(await lib.get('/me/preferences', lib.admin)))
    shaped('StaffPreferences', ok(await lib.put('/me/preferences', lib.admin, { tableDensity: 'compact' })))

    const dash = ok(await lib.get('/dashboard', lib.admin))
    shaped('Dashboard', dash)
    expect(Object.keys(dash.totals).sort()).toEqual(['activeLoans', 'availableCopies', 'copies', 'dueToday', 'holdsReady', 'holdsWaiting', 'members', 'outstandingFines', 'overdueLoans', 'titles', 'titlesOnLoan'])
    expect(Object.keys(dash.loansByDay[0]).sort()).toEqual(['checkouts', 'date', 'returns'])
    expect(Object.keys(dash.popularBooks[0]).sort()).toEqual(['authors', 'bookId', 'coverUrl', 'loans', 'title'])
    expect(Object.keys(dash.genreBreakdown[0]).sort()).toEqual(['count', 'genre'])
    dash.recentActivity.forEach((a: unknown) => shaped('ActivityEntry', a))
    ok(await lib.get('/dashboard/activity', lib.admin)).forEach((a: unknown) => shaped('ActivityEntry', a))
    const charts = ok(await lib.get('/dashboard/analytics', lib.admin))
    shaped('DashboardAnalytics', charts)
    expect(Object.keys(charts.summary).sort()).toEqual(['checkouts', 'holdsPlaced', 'newMembers', 'returns'])
    expect(Object.keys(charts.days[0]).sort()).toEqual(['checkouts', 'date', 'holdsPlaced', 'overdue', 'returns'])
    expect(Object.keys(charts.months[0]).sort()).toEqual(['checkouts', 'month', 'returns'])
    expect(Object.keys(charts.popularBooks[0]).sort()).toEqual(['authors', 'bookId', 'coverUrl', 'loans', 'title'])
    expect(Object.keys(charts.activeMembers[0]).sort()).toEqual(['loans', 'memberId', 'name'])
    expect(Object.keys(charts.genres[0]).sort()).toEqual(['checkouts', 'genre', 'titles'])
    expect(Object.keys(charts.inventory[0]).sort()).toEqual(['count', 'status'])

    const settings = ok(await lib.get('/settings'))
    shaped('Settings', settings)
    shaped('Settings', ok(await lib.put('/settings', lib.admin, settings)))

    const text = ok(await lib.get(`/books/${book.id}/text`, member))
    shaped('BookText', text)
    text.chapters.forEach((c: unknown) => shaped('Chapter', c))
    shaped('Reading', ok(await lib.put(`/me/reading/${book.id}`, member, { position: 10, percent: 5 })))
    ok(await lib.get('/me/reading', member)).forEach((r: unknown) => shaped('Reading', r))
    ok(await lib.put(`/books/${book.id}/favorite`, member), 204)
    ok(await lib.get('/me/favorites', member)).forEach((b: unknown) => shaped('BookSummary', b))
    shaped('ReadingStats', ok(await lib.get('/me/stats', member)))
    shaped('ReadingStats', ok(await lib.put('/me/goal', member, { goal: 12 })))
    const mark = ok(await lib.post('/me/highlights', member, { bookId: book.id, startBlock: 0, startChar: 0, endBlock: 0, endChar: 5, quote: 'It was', color: 'yellow' }), 201)
    shaped('Highlight', mark)
    shaped('Highlight', ok(await lib.patch(`/me/highlights/${mark.id}`, member, { note: 'Nice' })))
    ok(await lib.get('/me/highlights', member)).forEach((h: unknown) => shaped('Highlight', h))
    const challenge = ok(await lib.post('/challenges', lib.admin, { title: 'Winter', description: '', goal: 2, startsOn: '2026-01-01', endsOn: '2099-01-01' }), 201)
    shaped('Challenge', challenge)
    const joined = ok(await lib.put(`/challenges/${challenge.id}/join`, member))
    shaped('Challenge', joined)
    joined.leaders.forEach((l: unknown) => shaped('ChallengeLeader', l))
    ok(await lib.get('/challenges', member)).forEach((c: unknown) => shaped('Challenge', c))
    shaped('LibrarianStatus', ok(await lib.get('/librarian')))

    const overview = ok(await lib.get('/admin/overview', lib.admin))
    shaped('AdminOverview', overview)
    expect(Object.keys(overview.users).sort()).toEqual(['admins', 'librarians', 'members', 'suspended', 'total'])
    expect(Object.keys(overview.books).sort()).toEqual(['copies', 'freeBooks', 'textsStored', 'titles'])
    expect(Object.keys(overview.reading).sort()).toEqual(['booksFinished', 'booksStarted', 'readers'])
    expect(Object.keys(overview.mostRead[0]).sort()).toEqual(['authors', 'bookId', 'coverUrl', 'readers', 'title'])
    pageOf('ActivityEntry', ok(await lib.get('/admin/activity', lib.admin)))
    shaped('BulkResult', ok(await lib.post('/admin/books/bulk', lib.admin, { ids: [other.id], action: 'ADD_COPY' })))
    shaped('TextStoreStatus', ok(await lib.get('/admin/texts', lib.admin)))
    shaped('TextStoreStatus', ok(await lib.post('/admin/texts', lib.admin, { limit: 5 })))
    await lib.settle()
    shaped('ImportResult', ok(await lib.upload('/books/import', lib.admin, 'b.csv', 'title,authors\nNew,Someone\n')))

    shaped('BookDetail', ok(await lib.upload(`/books/${book.id}/file`, lib.admin, 'f.txt', 'Some words.')))
    const link = ok(await lib.get(`/books/${book.id}/file`, member))
    shaped('FileLink', link)
    shaped('StorageStatus', ok(await lib.get('/admin/storage', lib.admin)))
  })

  it('for the inventory pages', async () => {
    const book = await lib.newBook('Emma', 'Jane Austen', 'Classics', 2)
    const m = await lib.newMember('Reader')
    const loan = ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: m.card, barcode: book.copies[0].barcode }), 201)
    ok(await lib.post(`/loans/${loan.id}/return`, lib.admin))
    shaped('InventorySummary', ok(await lib.get('/inventory/summary', lib.admin)))
    pageOf('InventoryCopy', ok(await lib.get('/copies', lib.admin)))
    ok(await lib.get(`/copies/${book.copies[0].id}/loans`, lib.admin)).forEach((l: unknown) => shaped('CopyLoan', l))
    shaped('Copy', ok(await lib.patch(`/copies/${book.copies[1].id}`, lib.admin, { condition: 'NEW' })))
    shaped('ImportResult', ok(await lib.upload('/books/import?dryRun=true', lib.admin, 'b.csv', 'title,authors\nNew,Someone\n')))
  })

  it('for the member profile', async () => {
    const m = await lib.newMember('Reader')
    shaped('MemberEligibility', ok(await lib.get(`/users/${m.id}/eligibility`, lib.admin)))
    shaped('User', ok(await lib.post(`/users/${m.id}/suspend`, lib.admin, { reason: 'test' })))
    shaped('User', ok(await lib.post(`/users/${m.id}/reactivate`, lib.admin, {})))
    const activity = ok(await lib.get(`/users/${m.id}/activity`, lib.admin))
    expect(activity.length).toBeGreaterThan(0)
    activity.forEach((a: unknown) => shaped('ActivityEntry', a))
    pageOf('User', ok(await lib.get('/users?sort=newest', lib.admin)))
  })

  it('for the reservations workspace', async () => {
    const book = await lib.newBook('Emma', 'Jane Austen', 'Classics', 1)
    const m = await lib.newMember('Reader')
    const hold = ok(await lib.post('/holds', m.token, { bookId: book.id }), 201)
    shaped('HoldSummary', ok(await lib.get('/holds/summary', lib.admin)))
    pageOf('Hold', ok(await lib.get('/holds?status=ALL&q=emma&sort=expiring', lib.admin)))
    shaped('Hold', ok(await lib.post(`/holds/${hold.id}/cancel`, lib.admin, { reason: 'test' })))
    expect(Object.keys(ok(await lib.post('/holds/expire', lib.admin)))).toEqual(['expired'])
  })

  it('for the ISBN lookup', async () => {
    lib.metadata.records.set('9780441172719', {
      title: 'Dune', subtitle: null, authors: 'Frank Herbert', publisher: 'Ace', publishedDate: '1990', publishedYear: 1990,
      description: null, language: 'English', pages: 535, coverUrl: null, subjects: [],
    })
    const found = ok(await lib.get('/isbn/9780441172719', lib.admin))
    shaped('IsbnLookup', found)
    shaped('BookMetadata', found.metadata)
    shaped('IsbnLookup', ok(await lib.get('/isbn/9780143127550', lib.admin)))
  })

  it('for errors', async () => {
    const err = ok(await lib.post('/auth/register', null, { fullName: '', email: 'x', password: 'y' }), 400)
    shaped('ApiErrorBody', err)
    expect(err.error).toBe('Bad Request')
    shaped('ApiErrorBody', ok(await lib.get('/loans'), 401))
    shaped('ApiErrorBody', ok(await lib.get('/nothing-here'), 404))
  })
})
