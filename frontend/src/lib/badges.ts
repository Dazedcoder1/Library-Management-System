import type { Challenge, ReadingStats } from '../api/types'

export interface BadgeDef {
  id: string
  title: string
  description: string
  /** How far along the reader is, and how far they need to get. */
  progress: (s: ReadingStats, challenges: Challenge[]) => [number, number]
}

const books = (n: number, title: string): BadgeDef => ({
  id: `books-${n}`,
  title,
  description: n === 1 ? 'Finish your first book' : `Finish ${n} books`,
  progress: (s) => [s.finishedTotal, n],
})

export const BADGES: BadgeDef[] = [
  books(1, 'First chapter'),
  books(5, 'Bookworm'),
  books(10, 'Page turner'),
  books(25, 'Avid reader'),
  books(50, 'Bibliophile'),
  books(100, 'Century club'),
  { id: 'streak-7', title: 'Week of reading', description: 'Read 7 days in a row', progress: (s) => [s.bestStreak, 7] },
  { id: 'streak-30', title: 'Habit formed', description: 'Read 30 days in a row', progress: (s) => [s.bestStreak, 30] },
  { id: 'genres-5', title: 'Explorer', description: 'Finish books in 5 different genres', progress: (s) => [s.genresFinished, 5] },
  {
    id: 'goal',
    title: 'Goal getter',
    description: "Reach this year's reading goal",
    progress: (s) => [s.finishedThisYear, s.readingGoal ?? Infinity],
  },
  {
    id: 'challenge',
    title: 'Challenge champion',
    description: 'Complete a reading challenge',
    progress: (_, cs) => [cs.some((c) => c.joined && c.finished >= c.goal) ? 1 : 0, 1],
  },
]

export function badgeStates(s: ReadingStats, challenges: Challenge[]) {
  return BADGES.map((b) => {
    const [have, need] = b.progress(s, challenges)
    return { ...b, have: Math.min(have, need), need, earned: have >= need }
  })
}

/** The last `count` days as YYYY-MM-DD in the reader's own time, oldest first. */
export function lastDays(count: number, now = new Date()): string[] {
  const out: string[] = []
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
  }
  return out
}
