import { describe, expect, it } from 'vitest'
import { presetRange, rangeProblem, shiftDay } from './dateRange'

describe('dashboard date ranges', () => {
  it('counts a preset back from today, both ends included', () => {
    expect(presetRange(30, new Date(2026, 11, 16, 9))).toEqual({ from: '2026-11-17', to: '2026-12-16' })
    expect(presetRange(7, new Date(2026, 2, 2))).toEqual({ from: '2026-02-24', to: '2026-03-02' })
  })

  it('moves across months and years', () => {
    expect(shiftDay('2026-01-01', -1)).toBe('2025-12-31')
    expect(shiftDay('2024-02-28', 1)).toBe('2024-02-29')
  })

  it('checks a custom range the way the server does', () => {
    expect(rangeProblem('2026-01-01', '2026-12-31')).toBeNull()
    expect(rangeProblem('2025-12-31', '2026-12-31')).toBeNull()
    expect(rangeProblem('2025-12-30', '2026-12-31')).toBe('Pick a range of up to one year.')
    expect(rangeProblem('2026-02-01', '2026-01-31')).toBe('The start date must be on or before the end date.')
    expect(rangeProblem('', '2026-01-31')).toBe('Pick both a start and an end date.')
  })
})
