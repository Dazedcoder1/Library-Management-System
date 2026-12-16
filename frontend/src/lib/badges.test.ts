import type { ReadingStats } from '../api/types'
import { badgeStates, lastDays } from './badges'

const stats: ReadingStats = {
  readingGoal: 3, finishedThisYear: 3, finishedTotal: 6, inProgress: 1, saved: 0,
  streakDays: 2, bestStreak: 8, recentDays: [], genresFinished: 2,
}

describe('badges', () => {
  it('marks what the reader has earned and how far along the rest are', () => {
    const b = Object.fromEntries(badgeStates(stats, []).map((x) => [x.id, x]))
    expect(b['books-1'].earned).toBe(true)
    expect(b['books-5'].earned).toBe(true)
    expect(b['books-10']).toMatchObject({ earned: false, have: 6, need: 10 })
    expect(b['streak-7'].earned).toBe(true)
    expect(b['genres-5'].earned).toBe(false)
    expect(b.goal.earned).toBe(true)
    expect(b.challenge.earned).toBe(false)
  })

  it('needs a goal to earn the goal badge', () => {
    const b = badgeStates({ ...stats, readingGoal: null }, []).find((x) => x.id === 'goal')!
    expect(b.earned).toBe(false)
  })

  it('lists the last days oldest first', () => {
    expect(lastDays(3, new Date(2026, 0, 2))).toEqual(['2025-12-31', '2026-01-01', '2026-01-02'])
  })
})
