import { ApiException } from './errors'

type Body = Record<string, unknown>

/**
 * Checks a JSON request body field by field, like the old server's bean validation: every broken field gets
 * one message, and the request fails with "Please check the highlighted fields." when any field is wrong.
 */
export class Check {
  private readonly errors: Record<string, string> = {}
  readonly body: Body

  constructor(body: unknown) {
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      throw new ApiException(400, "The request couldn't be read. Please check the values and try again.")
    }
    this.body = body as Body
  }

  fail(field: string, message: string) {
    if (!(field in this.errors)) this.errors[field] = message
  }

  /** A text field. Empty or blank text counts as missing. Returns the text as sent (not trimmed) or null. */
  str(field: string, opts: { required?: string; min?: number; max?: number; minMsg?: string; maxMsg?: string; pattern?: RegExp; patternMsg?: string; email?: string } = {}): string | null {
    const v = this.body[field]
    if (v === undefined || v === null) {
      if (opts.required) this.fail(field, opts.required)
      return null
    }
    if (typeof v !== 'string') {
      throw new ApiException(400, "The request couldn't be read. Please check the values and try again.")
    }
    if (opts.required && v.trim() === '') {
      this.fail(field, opts.required)
      return v
    }
    if (opts.min !== undefined && v.length < opts.min) this.fail(field, opts.minMsg ?? `Use at least ${opts.min} characters`)
    if (opts.max !== undefined && v.length > opts.max) this.fail(field, opts.maxMsg ?? `Use at most ${opts.max} characters`)
    if (opts.email && v.trim() !== '' && !EMAIL.test(v.trim())) this.fail(field, opts.email)
    if (opts.pattern && !opts.pattern.test(v)) this.fail(field, opts.patternMsg ?? 'Enter a valid value')
    return v
  }

  /** A whole number. Strings and fractions are refused as unreadable, like the old server. */
  int(field: string, opts: { required?: string; min?: number; max?: number; minMsg?: string; maxMsg?: string } = {}): number | null {
    const v = this.body[field]
    if (v === undefined || v === null || v === '') {
      if (opts.required) this.fail(field, opts.required)
      return null
    }
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+$/.test(v.trim()) ? Number(v) : NaN
    if (!Number.isInteger(n)) {
      throw new ApiException(400, "The request couldn't be read. Please check the values and try again.")
    }
    if (opts.min !== undefined && n < opts.min) this.fail(field, opts.minMsg ?? `Must be at least ${opts.min}`)
    if (opts.max !== undefined && n > opts.max) this.fail(field, opts.maxMsg ?? `Must be at most ${opts.max}`)
    return n
  }

  /** A decimal amount, returned in hundredths (paise or cents) so sums stay exact. */
  money(field: string, opts: { required?: string; min?: number; minMsg?: string } = {}): number | null {
    const v = this.body[field]
    if (v === undefined || v === null || v === '') {
      if (opts.required) this.fail(field, opts.required)
      return null
    }
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
    if (!Number.isFinite(n)) {
      throw new ApiException(400, "The request couldn't be read. Please check the values and try again.")
    }
    const text = String(v)
    const [whole, frac = ''] = text.replace('-', '').split('.')
    if (whole.length > 8 || frac.replace(/0+$/, '').length > 2) {
      this.fail(field, 'Use at most 8 digits and 2 decimals')
    }
    if (opts.min !== undefined && n < opts.min) {
      this.fail(field, opts.minMsg ?? `Must be at least ${opts.min}`)
    }
    return Math.round(n * 100)
  }

  num(field: string, opts: { required?: string; min?: number; max?: number } = {}): number | null {
    const v = this.body[field]
    if (v === undefined || v === null || v === '') {
      if (opts.required) this.fail(field, opts.required)
      return null
    }
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
    if (!Number.isFinite(n)) {
      throw new ApiException(400, "The request couldn't be read. Please check the values and try again.")
    }
    if (opts.min !== undefined && n < opts.min) this.fail(field, `Must be at least ${opts.min}`)
    if (opts.max !== undefined && n > opts.max) this.fail(field, `Must be at most ${opts.max}`)
    return n
  }

  bool(field: string): boolean | null {
    const v = this.body[field]
    if (v === undefined || v === null) return null
    if (typeof v !== 'boolean') {
      throw new ApiException(400, "The request couldn't be read. Please check the values and try again.")
    }
    return v
  }

  /** One of a fixed set of words, like a role or a status. Anything else is unreadable. */
  oneOf<T extends string>(field: string, values: readonly T[], required?: string): T | null {
    const v = this.body[field]
    if (v === undefined || v === null || v === '') {
      if (required) this.fail(field, required)
      return null
    }
    if (typeof v !== 'string' || !values.includes(v as T)) {
      throw new ApiException(400, "The request couldn't be read. Please check the values and try again.")
    }
    return v as T
  }

  strList(field: string, maxEach: number): string[] | null {
    const v = this.body[field]
    if (v === undefined || v === null) return null
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) {
      throw new ApiException(400, "The request couldn't be read. Please check the values and try again.")
    }
    v.forEach((x: string, i: number) => {
      if (x.length > maxEach) this.fail(`${field}[${i}]`, `Use at most ${maxEach} characters`)
    })
    return v as string[]
  }

  /** Throws the collected field messages, if any. */
  done() {
    if (Object.keys(this.errors).length > 0) {
      throw new ApiException(400, 'Please check the highlighted fields.', { ...this.errors })
    }
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+$/

export function blankToNull(s: string | null | undefined): string | null {
  return s === null || s === undefined || s.trim() === '' ? null : s.trim()
}

export function clamp(size: number) {
  return Math.min(Math.max(size, 1), 100)
}

/** Reads a query parameter as a whole number, or the default. Text that isn't a number is unreadable. */
export function intParam(value: string | undefined, fallback: number): number
export function intParam(value: string | undefined, fallback: null): number | null
export function intParam(value: string | undefined, fallback: number | null): number | null {
  if (value === undefined || value === '') return fallback
  if (!/^-?\d+$/.test(value.trim())) {
    throw new ApiException(400, "The request couldn't be read. Please check the values and try again.")
  }
  return Number(value)
}

export function idParam(value: string | undefined): number {
  if (value === undefined || !/^\d{1,15}$/.test(value)) throw new ApiException(404, 'Not found.')
  return Number(value)
}
