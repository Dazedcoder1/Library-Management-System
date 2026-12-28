import { describe, expect, it } from 'vitest'
import { bucketOf, bucketsBetween, csvCell, defaultGroup } from '../src/routes/reports'
import { library, ok } from './support'

const DAY = 24 * 60 * 60 * 1000

describe('report buckets and CSV cells', () => {
  it('groups days into weeks from Monday and into months', () => {
    expect(bucketOf('2026-03-04', 'week')).toBe('2026-03-02')
    expect(bucketOf('2026-03-01', 'week')).toBe('2026-02-23')
    expect(bucketOf('2026-03-31', 'month')).toBe('2026-03-01')
    expect(bucketsBetween('2026-01-30', '2026-03-02', 'month')).toEqual(['2026-01-01', '2026-02-01', '2026-03-01'])
    expect(bucketsBetween('2026-03-01', '2026-03-10', 'week')).toEqual(['2026-02-23', '2026-03-02', '2026-03-09'])
    expect(defaultGroup('2026-03-01', '2026-03-31')).toBe('day')
    expect(defaultGroup('2026-01-01', '2026-03-31')).toBe('week')
    expect(defaultGroup('2025-04-01', '2026-03-31')).toBe('month')
  })

  it('keeps spreadsheet formulas from running', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
    expect(csvCell('+1')).toBe("'+1")
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(csvCell('\tcmd')).toBe("'\tcmd")
    expect(csvCell(-5)).toBe('-5')
    expect(csvCell('Plain, with comma')).toBe('"Plain, with comma"')
    expect(csvCell(null)).toBe('')
  })
})

describe('operational reports', () => {
  const lib = library()
  const today = () => new Date(lib.now).toISOString().slice(0, 10)

  it('counts circulation by day and lists the most borrowed and overdue books', async () => {
    const dune = await lib.newBook('Dune', 'Frank Herbert', 'Science Fiction', 3)
    const emma = await lib.newBook('Emma', 'Jane Austen', 'Classics', 1)
    const asha = await lib.newMember('Asha')
    const bina = await lib.newMember('Bina')
    const first = ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: asha.card, barcode: dune.copies[0].barcode }), 201)
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: bina.card, barcode: dune.copies[1].barcode }), 201)
    lib.now += DAY
    const late = ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: asha.card, barcode: emma.copies[0].barcode }), 201)
    ok(await lib.post(`/loans/${first.id}/renew`, asha.token))
    lib.now += DAY
    ok(await lib.post(`/loans/${first.id}/return`, lib.admin, {}))
    lib.now += 20 * DAY

    const r = ok(await lib.get(`/reports/circulation?from=2026-03-01&to=${today()}`, lib.admin))
    expect(r).toMatchObject({ kind: 'circulation', from: '2026-03-01', group: 'day' })
    const figure = (label: string) => r.figures.find((f: { label: string }) => f.label === label).value
    expect([figure('Checkouts'), figure('Returns'), figure('Renewals'), figure('Overdue now'), figure('Borrowers')]).toEqual([3, 1, 1, 2, 2])
    const activity = r.tables.find((t: { key: string }) => t.key === 'activity')
    expect(activity.rows.slice(0, 4)).toEqual([
      { period: '2026-03-01', checkouts: 0, returns: 0, renewals: 0 },
      { period: '2026-03-02', checkouts: 2, returns: 0, renewals: 0 },
      { period: '2026-03-03', checkouts: 1, returns: 0, renewals: 1 },
      { period: '2026-03-04', checkouts: 0, returns: 1, renewals: 0 },
    ])
    expect(r.tables.find((t: { key: string }) => t.key === 'mostBorrowed').rows[0]).toEqual({ title: 'Dune', authors: 'Frank Herbert', checkouts: 2 })
    const overdue = r.tables.find((t: { key: string }) => t.key === 'overdue').rows
    expect(overdue.map((o: { title: string }) => o.title)).toEqual(['Dune', 'Emma'])
    expect(overdue[1]).toMatchObject({ card: asha.card, daysLate: 7 })
    void late

    const weekly = ok(await lib.get(`/reports/circulation?from=2026-03-01&to=${today()}&group=week`, lib.admin))
    expect(weekly.tables[0].rows[1]).toEqual({ period: '2026-03-02', checkouts: 3, returns: 1, renewals: 1 })
  })

  it('exports one table as CSV with formulas made plain, and checks who asks and what', async () => {
    await lib.newBook('=HYPERLINK("http://x")', 'Someone', 'Classics', 1)
    const m = await lib.newMember('Asha')
    const res = await lib.raw(`/api/reports/inventory?from=2026-03-01&to=${today()}&format=csv&table=lowCirculation`, { headers: { Authorization: `Bearer ${lib.admin}` } })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/csv')
    expect(res.headers.get('content-disposition')).toContain('inventory-lowCirculation-2026-03-01')
    const text = new TextDecoder().decode(res.bytes)
    // A byte order mark first, so spreadsheets read the file as UTF-8. TextDecoder drops it from the text.
    expect([...res.bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(text.split('\r\n')[0]).toBe('Book,Author,Copies,Last borrowed')
    expect(text).toContain(`"'=HYPERLINK(""http://x"")"`)

    ok(await lib.get('/reports/inventory', m.token), 403)
    ok(await lib.get('/reports/payroll', lib.admin), 404)
    ok(await lib.get('/reports/inventory?group=year', lib.admin), 400)
    ok(await lib.get('/reports/inventory?format=csv&table=nope', lib.admin), 400)
    ok(await lib.get('/reports/inventory?from=2026-13-01', lib.admin), 400)
  })

  it('reports copies by status and condition, growth, and titles nobody borrowed', async () => {
    const dune = await lib.newBook('Dune', 'Frank Herbert', 'Science Fiction', 2)
    await lib.newBook('Emma', 'Jane Austen', 'Classics', 1)
    const m = await lib.newMember('Asha')
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: m.card, barcode: dune.copies[0].barcode }), 201)
    ok(await lib.patch(`/copies/${dune.copies[1].id}`, lib.admin, { status: 'DAMAGED' }))

    const r = ok(await lib.get(`/reports/inventory?from=2026-03-01&to=${today()}`, lib.admin))
    const figure = (label: string) => r.figures.find((f: { label: string }) => f.label === label).value
    expect([figure('Titles'), figure('Physical copies'), figure('On the shelf'), figure('Damaged'), figure('Copies added')]).toEqual([2, 3, 1, 1, 3])
    const status = Object.fromEntries(r.tables[0].rows.map((s: { status: string; copies: number }) => [s.status, s.copies]))
    expect(status).toMatchObject({ 'On the shelf': 1, 'On loan': 1, Damaged: 1, Lost: 0 })
    expect(r.tables.find((t: { key: string }) => t.key === 'lowCirculation').rows.map((q: { title: string }) => q.title)).toEqual(['Emma'])
  })

  it('names members only by card, and groups late returns without naming anyone', async () => {
    const book = await lib.newBook('Dune', 'Frank Herbert', 'Science Fiction', 2)
    const asha = await lib.newMember('Asha Verma')
    lib.now += DAY
    await lib.newMember('Bina Rao')
    const loan = ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: asha.card, barcode: book.copies[0].barcode }), 201)
    lib.now += 19 * DAY
    ok(await lib.post(`/loans/${loan.id}/return`, lib.admin, {}))

    const r = ok(await lib.get(`/reports/members?from=2026-03-01&to=${today()}`, lib.admin))
    const text = JSON.stringify(r)
    expect(text).not.toContain('Asha')
    expect(text).not.toContain('Bina')
    expect(r.tables.find((t: { key: string }) => t.key === 'mostActive').rows).toEqual([{ card: asha.card, checkouts: 1 }])
    const bands = Object.fromEntries(r.tables.find((t: { key: string }) => t.key === 'lateReturns').rows.map((b: { band: string; returns: number }) => [b.band, b.returns]))
    expect(bands['4 to 7 days']).toBe(1)
    const figure = (label: string) => r.figures.find((f: { label: string }) => f.label === label).value
    expect([figure('Members'), figure('New members'), figure('Borrowed in this period')]).toEqual([2, 2, 1])
  })

  it('sums money charged, collected and waived, and lists payments by card', async () => {
    const m = await lib.newMember('Asha')
    const a = ok(await lib.post('/fines', lib.admin, { memberId: m.id, amount: 10, reason: 'OVERDUE' }), 201)
    const b = ok(await lib.post('/fines', lib.admin, { memberId: m.id, amount: 4.5, reason: 'LOST' }), 201)
    lib.now += DAY
    ok(await lib.post(`/fines/${a.id}/pay`, lib.admin, { amount: 6, method: 'CARD' }))
    ok(await lib.post(`/fines/${b.id}/waive`, lib.admin, { note: 'Hardship' }))

    const r = ok(await lib.get(`/reports/financial?from=2026-03-01&to=${today()}`, lib.admin))
    const figure = (label: string) => r.figures.find((f: { label: string }) => f.label === label).value
    expect([figure('Charged'), figure('Collected'), figure('Waived'), figure('Owed now')]).toEqual([14.5, 6, 4.5, 4])
    const days = r.tables.find((t: { key: string }) => t.key === 'collection').rows
    expect(days.find((d: { period: string }) => d.period === '2026-03-03')).toEqual({ period: '2026-03-03', charged: 0, collected: 6, waived: 4.5 })
    const payments = r.tables.find((t: { key: string }) => t.key === 'payments').rows
    expect(payments).toEqual([expect.objectContaining({ card: m.card, amount: 6, method: 'Card', receivedBy: 'Admin' })])
    expect(r.tables.find((t: { key: string }) => t.key === 'methods').rows[1]).toEqual({ method: 'Card', payments: 1, amount: 6 })
  })
})
