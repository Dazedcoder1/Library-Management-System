import { describe, expect, it } from 'vitest'
import { shortName } from '../src/routes/challenges'
import { streaks } from '../src/routes/reading'
import { library, ok } from './support'

describe('streaks', () => {
  it('counts the run of days up to today or yesterday and the best run', () => {
    expect(streaks([], '2026-12-15')).toEqual({ streakDays: 0, bestStreak: 0, recentDays: [] })
    expect(streaks(['2026-12-13', '2026-12-14', '2026-12-15'], '2026-12-15').streakDays).toBe(3)
    expect(streaks(['2026-12-13', '2026-12-14'], '2026-12-15').streakDays).toBe(2)
    expect(streaks(['2026-12-12', '2026-12-13'], '2026-12-15').streakDays).toBe(0)
    const s = streaks(['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-12-15'], '2026-12-15')
    expect(s.bestStreak).toBe(4)
    expect(s.streakDays).toBe(1)
    expect(s.recentDays).toEqual(['2026-12-15'])
  })

  it('shortens names for leaderboards', () => {
    expect(shortName('Asha Rao')).toBe('Asha R.')
    expect(shortName('Ira')).toBe('Ira')
  })
})

describe('highlights and challenges', () => {
  const lib = library()

  it('keeps a reader\'s highlights and notes to themselves', async () => {
    const book = await lib.newBook('A Tale', 'Anon', 'Fiction', 1)
    const a = await lib.newMember('Asha Rao')
    const b = await lib.newMember('Ben')
    const mark = { bookId: book.id, startBlock: 2, startChar: 4, endBlock: 2, endChar: 30, quote: 'It was a dark night', color: 'green' }
    const h = ok(await lib.post('/me/highlights', a.token, mark), 201)
    expect(h.quote).toBe('It was a dark night')
    expect(h.title).toBe('A Tale')
    ok(await lib.post('/me/highlights', a.token, { ...mark, endBlock: 1 }), 400)
    ok(await lib.post('/me/highlights', a.token, { ...mark, color: 'purple' }), 400)
    ok(await lib.post('/me/highlights', null, mark), 401)

    const noted = ok(await lib.patch(`/me/highlights/${h.id}`, a.token, { note: 'Lovely start', color: 'pink' }))
    expect(noted.note).toBe('Lovely start')
    expect(noted.color).toBe('pink')
    expect(ok(await lib.get(`/me/highlights?bookId=${book.id}`, a.token))).toHaveLength(1)
    expect(ok(await lib.get('/me/highlights', a.token))).toHaveLength(1)
    expect(ok(await lib.get('/me/highlights', b.token))).toEqual([])
    ok(await lib.patch(`/me/highlights/${h.id}`, b.token, { note: 'mine' }), 404)
    ok(await lib.delete(`/me/highlights/${h.id}`, b.token), 204)
    expect(ok(await lib.get('/me/highlights', a.token))).toHaveLength(1)
    ok(await lib.delete(`/me/highlights/${h.id}`, a.token), 204)
    expect(ok(await lib.get('/me/highlights', a.token))).toEqual([])
  })

  it('runs a reading challenge with a leaderboard', async () => {
    const a = await lib.newMember('Asha Rao')
    const b = await lib.newMember('Ben Okafor')
    const today = new Date().toISOString().slice(0, 10)
    const body = { title: 'Winter reading', description: 'Three books', goal: 3, startsOn: '2026-01-01', endsOn: '2099-12-31' }
    ok(await lib.post('/challenges', a.token, body), 403)
    ok(await lib.post('/challenges', lib.admin, { ...body, endsOn: '2025-01-01' }), 400)
    const ch = ok(await lib.post('/challenges', lib.admin, body), 201)
    expect(ch.status).toBe(today < body.startsOn ? 'UPCOMING' : 'ACTIVE')

    const joined = ok(await lib.put(`/challenges/${ch.id}/join`, a.token))
    expect(joined.joined).toBe(true)
    ok(await lib.put(`/challenges/${ch.id}/join`, b.token))
    const book = await lib.newBook('Short One', 'Anon', 'Fiction', 1)
    ok(await lib.put(`/me/reading/${book.id}`, a.token, { position: 100, percent: 100 }))

    const seen = ok(await lib.get('/challenges', b.token)).find((x: { id: number }) => x.id === ch.id)
    expect(seen.members).toBe(2)
    expect(seen.leaders[0]).toEqual({ name: 'Asha R.', finished: 1, you: false })
    expect(seen.leaders[1]).toEqual({ name: 'Ben O.', finished: 0, you: true })

    const left = ok(await lib.delete(`/challenges/${ch.id}/join`, a.token))
    expect(left.joined).toBe(false)
    expect(left.members).toBe(1)
    ok(await lib.delete(`/challenges/${ch.id}`, a.token), 403)
    ok(await lib.delete(`/challenges/${ch.id}`, lib.admin), 204)
    expect(ok(await lib.get('/challenges', b.token)).find((x: { id: number }) => x.id === ch.id)).toBeUndefined()
  })

  it('counts a reading day and the streak in the stats', async () => {
    const a = await lib.newMember('Ira')
    const book = await lib.newBook('Any', 'Anon', 'Fiction', 1)
    ok(await lib.put(`/me/reading/${book.id}`, a.token, { position: 10, percent: 5 }))
    const stats = ok(await lib.get('/me/stats', a.token))
    expect(stats.streakDays).toBe(1)
    expect(stats.bestStreak).toBe(1)
    expect(stats.recentDays).toHaveLength(1)
  })
})
