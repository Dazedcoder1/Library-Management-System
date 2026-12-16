/** Date ranges for the staff dashboard's charts, as YYYY-MM-DD days in the browser's own calendar. */

export type RangePreset = '7' | '30' | '90' | '365' | 'custom'

export const RANGE_PRESETS: { value: RangePreset; label: string }[] = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: '12 months' },
  { value: 'custom', label: 'Custom' },
]

export function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function shiftDay(day: string, by: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return isoDay(new Date(y, m - 1, d + by))
}

/** The last `days` days, ending today. */
export function presetRange(days: number, today: Date = new Date()): { from: string; to: string } {
  const to = isoDay(today)
  return { from: shiftDay(to, -(days - 1)), to }
}

/** A message to show when a custom range can't be asked for, or null when it can. Mirrors the server's own checks. */
export function rangeProblem(from: string, to: string): string | null {
  const day = /^\d{4}-\d{2}-\d{2}$/
  if (!day.test(from) || !day.test(to)) return 'Pick both a start and an end date.'
  if (from > to) return 'The start date must be on or before the end date.'
  if (shiftDay(from, 365) < to) return 'Pick a range of up to one year.'
  return null
}

/** "14 Dec" for a day, "Dec 2026" for a month (YYYY-MM). */
export function dayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
}
