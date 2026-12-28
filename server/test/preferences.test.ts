import { describe, expect, it } from 'vitest'
import { library, ok } from './support'

describe('staff preferences', () => {
  const lib = library()

  it('starts from the defaults, saves only what is sent and keeps the rest', async () => {
    expect(ok(await lib.get('/me/preferences', lib.admin))).toEqual({
      tableDensity: 'comfortable',
      catalogueView: 'grid',
      circulationTab: 'ACTIVE',
      dashboardRange: '30',
      mutedAlerts: [],
      reduceMotion: false,
      largerText: false,
    })
    ok(await lib.put('/me/preferences', lib.admin, { tableDensity: 'compact', circulationTab: 'OVERDUE' }))
    const saved = ok(await lib.put('/me/preferences', lib.admin, { largerText: true }))
    expect(saved).toMatchObject({ tableDensity: 'compact', circulationTab: 'OVERDUE', largerText: true, catalogueView: 'grid' })
    expect(ok(await lib.get('/me/preferences', lib.admin))).toEqual(saved)
  })

  it('refuses values it does not know, and members have no staff preferences', async () => {
    ok(await lib.put('/me/preferences', lib.admin, { tableDensity: 'tiny' }), 400)
    ok(await lib.put('/me/preferences', lib.admin, { reduceMotion: 'yes' }), 400)
    ok(await lib.put('/me/preferences', lib.admin, { mutedAlerts: ['STAFF_ANNOUNCE'] }), 400)
    ok(await lib.put('/me/preferences', lib.admin, { mutedAlerts: ['NOPE'] }), 400)
    const asha = await lib.newMember('Asha')
    ok(await lib.get('/me/preferences', asha.token), 403)
    ok(await lib.put('/me/preferences', asha.token, { tableDensity: 'compact' }), 403)
  })

  it('stops the alert kinds a staff member turned off, but not announcements', async () => {
    ok(await lib.post('/users', lib.admin, { fullName: 'Ravi Desk', email: 'ravi@test.local', password: 'password1', role: 'LIBRARIAN' }), 201)
    const ravi = await lib.login('ravi@test.local', 'password1')
    ok(await lib.put('/me/preferences', ravi, { mutedAlerts: ['STAFF_HOLD_REQUEST'] }))

    const book = await lib.newBook('Dune', 'Frank Herbert', 'Science Fiction', 1)
    const asha = await lib.newMember('Asha')
    ok(await lib.post('/loans/checkout', lib.admin, { cardNumber: asha.card, barcode: book.copies[0].barcode }), 201)
    ok(await lib.post('/holds', (await lib.newMember('Bina')).token, { bookId: book.id }), 201)
    ok(await lib.post('/staff/announcements', lib.admin, { title: 'Stocktake', message: 'Friday' }), 201)

    const kinds = (token: string) => lib.get('/notifications/history', token).then((r) => ok(r).content.map((n: { type: string }) => n.type).sort())
    expect(await kinds(ravi)).toEqual(['STAFF_ANNOUNCE'])
    expect(await kinds(lib.admin)).toEqual(['STAFF_ANNOUNCE', 'STAFF_HOLD_REQUEST'])
  })
})
