import type { BookMetadata } from '../api/types'

// The demo has no server, so it asks Open Library from the browser, the way the real server does.

/** The bare digits of a valid ISBN-10 or ISBN-13, or null. */
export function cleanIsbn(raw: string): string | null {
  const s = raw.replace(/[\s-]/g, '').toUpperCase()
  if (/^\d{13}$/.test(s)) return [...s].reduce((t, d, i) => t + Number(d) * (i % 2 ? 3 : 1), 0) % 10 === 0 ? s : null
  if (/^\d{9}[\dX]$/.test(s)) return [...s].reduce((t, d, i) => t + (d === 'X' ? 10 : Number(d)) * (10 - i), 0) % 11 === 0 ? s : null
  return null
}

/** The same book's number in both forms. */
export function isbnForms(isbn: string): string[] {
  if (isbn.length === 10) {
    const body = '978' + isbn.slice(0, 9)
    const sum = [...body].reduce((t, d, i) => t + Number(d) * (i % 2 ? 3 : 1), 0)
    return [isbn, body + ((10 - (sum % 10)) % 10)]
  }
  if (isbn.length === 13 && isbn.startsWith('978')) {
    const body = isbn.slice(3, 12)
    const check = (11 - ([...body].reduce((t, d, i) => t + Number(d) * (10 - i), 0) % 11)) % 11
    return [isbn, body + (check === 10 ? 'X' : String(check))]
  }
  return [isbn]
}

const LANGUAGES: Record<string, string> = {
  eng: 'English',
  hin: 'Hindi',
  ben: 'Bengali',
  urd: 'Urdu',
  tam: 'Tamil',
  fre: 'French',
  fra: 'French',
  ger: 'German',
  deu: 'German',
  spa: 'Spanish',
  jpn: 'Japanese',
}

type Json = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const text = (v: unknown) => str(v) ?? (v && typeof v === 'object' ? str((v as Json).value) : null)
const names = (v: unknown) =>
  Array.isArray(v) ? v.map((x) => (x && typeof x === 'object' ? str((x as Json).name) : null)).filter((x): x is string => !!x) : []

async function getJson(url: string): Promise<Json | null> {
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as Json
}

export async function openLibraryLookup(isbn: string): Promise<BookMetadata | null> {
  const data = await getJson(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`)
  const book = data?.[`ISBN:${isbn}`] as Json | undefined
  if (!book || typeof book !== 'object') return null
  const edition = await getJson(`https://openlibrary.org/isbn/${isbn}.json`).catch(() => null)
  const langKey = Array.isArray(edition?.languages) ? str((edition.languages[0] as Json | undefined)?.key) : null
  const date = str(book.publish_date)
  const year = date?.match(/\b(\d{4})\b/)?.[1]
  const cover = book.cover as Json | undefined
  const pages = Number(book.number_of_pages ?? edition?.number_of_pages)
  const coverUrl = str(cover?.large) ?? str(cover?.medium)
  const description = text(edition?.description) ?? text(book.notes)
  return {
    title: str(book.title),
    subtitle: str(book.subtitle),
    authors: names(book.authors).join(', ') || null,
    publisher: names(book.publishers)[0] ?? null,
    publishedDate: date,
    publishedYear: year ? Number(year) : null,
    description: description ? description.slice(0, 4000) : null,
    language: langKey ? (LANGUAGES[langKey.replace('/languages/', '')] ?? null) : null,
    pages: Number.isInteger(pages) && pages > 0 ? pages : null,
    coverUrl: coverUrl ? coverUrl.replace(/^http:\/\//, 'https://') : null,
    subjects: names(book.subjects).slice(0, 20),
  }
}
