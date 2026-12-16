import { describe, expect, it } from 'vitest'
import { countProgress } from './CountUp'

describe('countProgress', () => {
  it('never goes below zero when the first frame comes before the start time', () => {
    expect(countProgress(995, 1000, 900)).toBe(0)
  })

  it('runs from 0 to 1 over the duration and stops at 1', () => {
    expect(countProgress(1000, 1000, 900)).toBe(0)
    expect(countProgress(1450, 1000, 900)).toBe(0.5)
    expect(countProgress(5000, 1000, 900)).toBe(1)
  })

  it('finishes at once when there is no duration', () => {
    expect(countProgress(1000, 1000, 0)).toBe(1)
  })
})
