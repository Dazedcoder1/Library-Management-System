import { currentLocale } from '../i18n'

const moneyFormatters = new Map<string, Intl.NumberFormat>()

export function formatMoney(amount: number | null | undefined, currency = 'INR', locale = currentLocale()): string {
  const value = Number(amount ?? 0)
  const key = `${locale ?? ''}|${currency}`
  let fmt = moneyFormatters.get(key)
  if (!fmt) {
    try {
      fmt = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 2 })
    } catch {
      fmt = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    }
    moneyFormatters.set(key, fmt)
  }
  return fmt.format(Number.isFinite(value) ? value : 0)
}

/** A shop price: whole amounts without decimals (₹499), others with two (₹299.50). */
export function formatPrice(amount: number, currency = 'INR', locale = currentLocale()): string {
  if (!Number.isInteger(amount)) return formatMoney(amount, currency, locale)
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(amount)
  } catch {
    return String(amount)
  }
}

export function formatDate(value: string | null | undefined, locale = currentLocale()): string {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(d)
}

export function formatDateTime(value: string | null | undefined, locale = currentLocale()): string {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d)
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
]

/** "in 3 days", "2 hours ago", "now". */
export function formatRelative(value: string | null | undefined, now: Date = new Date(), locale = currentLocale()): string {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  const diffSec = Math.round((d.getTime() - now.getTime()) / 1000)
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  for (const [unit, secs] of UNITS) {
    if (Math.abs(diffSec) >= secs) return rtf.format(Math.round(diffSec / secs), unit)
  }
  return 'just now'
}

/** Whole days from now until the date (negative when past). */
export function daysUntil(value: string, now: Date = new Date()): number {
  const d = new Date(value)
  const startOf = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate())
  return Math.round((startOf(d) - startOf(now)) / 86_400_000)
}

export function initials(name: string | null | undefined): string {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  const first = parts[0][0] ?? ''
  const last = parts.length > 1 ? parts[parts.length - 1][0] : ''
  return (first + last).toUpperCase()
}

export function titleCase(value: string): string {
  return value
    .toLowerCase()
    .split(/[_\s]+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ')
}

export function pluralize(count: number, word: string, plural = `${word}s`): string {
  return `${count} ${count === 1 ? word : plural}`
}
