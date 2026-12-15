import { describe, expect, it } from 'vitest'
import { daysUntil, formatDate, formatMoney, formatPrice, formatRelative, initials, titleCase } from './format'

describe('formatMoney', () => {
  it('formats in the library currency', () => {
    expect(formatMoney(1250, 'INR', 'en-IN')).toBe('₹1,250.00')
    expect(formatMoney(3.5, 'USD', 'en-US')).toBe('$3.50')
  })

  it('treats missing amounts as zero', () => {
    expect(formatMoney(null, 'USD', 'en-US')).toBe('$0.00')
    expect(formatMoney(undefined, 'USD', 'en-US')).toBe('$0.00')
  })

  it('falls back to a plain number for an unknown currency code', () => {
    expect(formatMoney(10, 'NOT-A-CODE', 'en-US')).toBe('10.00')
  })
})

describe('formatPrice', () => {
  it('drops decimals from whole prices only', () => {
    expect(formatPrice(499, 'INR', 'en-IN')).toBe('₹499')
    expect(formatPrice(299.5, 'INR', 'en-IN')).toBe('₹299.50')
    expect(formatPrice(1299, 'USD', 'en-US')).toBe('$1,299')
  })
})

describe('dates', () => {
  const now = new Date('2026-12-14T12:00:00Z')

  it('formats a short date and handles empty values', () => {
    expect(formatDate('2026-12-24T10:00:00Z', 'en-GB')).toBe('24 Dec 2026')
    expect(formatDate(null)).toBe('—')
    expect(formatDate('nonsense')).toBe('—')
  })

  it('describes time relative to now', () => {
    expect(formatRelative('2026-12-17T12:00:00Z', now, 'en')).toBe('in 3 days')
    expect(formatRelative('2026-12-14T10:00:00Z', now, 'en')).toBe('2 hours ago')
    expect(formatRelative('2026-12-14T11:59:50Z', now, 'en')).toBe('just now')
  })

  it('counts whole days until a due date', () => {
    expect(daysUntil('2026-12-16T08:00:00', new Date('2026-12-14T23:00:00'))).toBe(2)
    expect(daysUntil('2026-12-10T08:00:00', new Date('2026-12-14T08:00:00'))).toBe(-4)
  })
})

describe('text helpers', () => {
  it('builds initials', () => {
    expect(initials('Shams Tahzib')).toBe('ST')
    expect(initials('madonna')).toBe('M')
    expect(initials('  ')).toBe('?')
  })

  it('title-cases enum values', () => {
    expect(titleCase('ON_HOLD_SHELF')).toBe('On Hold Shelf')
  })
})
