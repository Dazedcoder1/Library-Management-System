import { ApiException } from './errors'

/** What a metadata provider knows about one edition. Every field may be missing. */
export interface BookMetadata {
  title: string | null
  subtitle: string | null
  authors: string | null
  publisher: string | null
  /** As the provider gives it, such as "March 2014". */
  publishedDate: string | null
  publishedYear: number | null
  description: string | null
  language: string | null
  pages: number | null
  coverUrl: string | null
  subjects: string[]
}

/** Looks up an edition by ISBN. Returns null when the provider has no record, and throws an ApiException when it fails. */
export interface MetadataClient {
  readonly name: string
  lookup(isbn: string): Promise<BookMetadata | null>
}

/** ISBN-10 or ISBN-13 with its check digit right; hyphens and spaces are ignored. Returns the bare digits, or null. */
export function cleanIsbn(raw: string): string | null {
  const s = raw.replace(/[\s-]/g, '').toUpperCase()
  if (/^\d{13}$/.test(s)) {
    const sum = [...s].reduce((t, d, i) => t + Number(d) * (i % 2 ? 3 : 1), 0)
    return sum % 10 === 0 ? s : null
  }
  if (/^\d{9}[\dX]$/.test(s)) {
    const sum = [...s].reduce((t, d, i) => t + (d === 'X' ? 10 : Number(d)) * (10 - i), 0)
    return sum % 11 === 0 ? s : null
  }
  return null
}

/** The same book's number in both forms, so a book saved under its ISBN-10 is found by its ISBN-13 and the other way round. */
export function isbnForms(isbn: string): string[] {
  if (isbn.length === 10) {
    const body = '978' + isbn.slice(0, 9)
    const sum = [...body].reduce((t, d, i) => t + Number(d) * (i % 2 ? 3 : 1), 0)
    return [isbn, body + ((10 - (sum % 10)) % 10)]
  }
  if (isbn.length === 13 && isbn.startsWith('978')) {
    const body = isbn.slice(3, 12)
    const sum = [...body].reduce((t, d, i) => t + Number(d) * (10 - i), 0)
    const check = (11 - (sum % 11)) % 11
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
  ita: 'Italian',
  por: 'Portuguese',
  rus: 'Russian',
  chi: 'Chinese',
  zho: 'Chinese',
  ara: 'Arabic',
  mar: 'Marathi',
  tel: 'Telugu',
  kan: 'Kannada',
  mal: 'Malayalam',
  guj: 'Gujarati',
  pan: 'Punjabi',
  nep: 'Nepali',
  kor: 'Korean',
  dut: 'Dutch',
  nld: 'Dutch',
}

const TIMEOUT_MS = 8_000
const MAX_BYTES = 1024 * 1024

type Json = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const text = (v: unknown) => str(v) ?? (v && typeof v === 'object' ? str((v as Json).value) : null)
const names = (v: unknown) =>
  Array.isArray(v) ? v.map((x) => (x && typeof x === 'object' ? str((x as Json).name) : null)).filter((x): x is string => !!x) : []

/**
 * Open Library (openlibrary.org): free, with no key to keep. Addresses are built from the checked ISBN, and redirects
 * are followed only while they stay on openlibrary.org, so nothing a person types can make the server call elsewhere.
 */
export class OpenLibraryClient implements MetadataClient {
  readonly name = 'Open Library'

  async lookup(isbn: string): Promise<BookMetadata | null> {
    const data = await this.get(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`)
    const book = data?.[`ISBN:${isbn}`] as Json | undefined
    if (!book || typeof book !== 'object') return null

    // The edition record holds the language and sometimes a description; the work record holds the rest.
    // Both are extras, so a failure there still returns what the first answer had.
    const edition = await this.get(`https://openlibrary.org/isbn/${isbn}.json`).catch(() => null)
    let description = text(edition?.description) ?? text(book.notes)
    const workKey = Array.isArray(edition?.works) ? str((edition.works[0] as Json | undefined)?.key) : null
    if (!description && workKey && /^\/works\/OL\d+W$/.test(workKey)) {
      const work = await this.get(`https://openlibrary.org${workKey}.json`).catch(() => null)
      description = text(work?.description)
    }
    const langKey = Array.isArray(edition?.languages) ? str((edition.languages[0] as Json | undefined)?.key) : null
    const date = str(book.publish_date)
    const year = date?.match(/\b(\d{4})\b/)?.[1]
    const cover = book.cover as Json | undefined
    const pages = Number(book.number_of_pages ?? edition?.number_of_pages)
    const coverUrl = str(cover?.large) ?? str(cover?.medium)
    return {
      title: str(book.title),
      subtitle: str(book.subtitle),
      authors: names(book.authors).join(', ') || null,
      publisher: names(book.publishers)[0] ?? null,
      publishedDate: date,
      publishedYear: year ? Number(year) : null,
      description: description ? description.replace(/\r\n/g, '\n').slice(0, 4000) : null,
      language: langKey ? (LANGUAGES[langKey.replace('/languages/', '')] ?? null) : null,
      pages: Number.isInteger(pages) && pages > 0 ? pages : null,
      coverUrl: coverUrl ? coverUrl.replace(/^http:\/\//, 'https://') : null,
      subjects: names(book.subjects).slice(0, 20),
    }
  }

  private async get(start: string): Promise<Json | null> {
    let url = new URL(start)
    try {
      for (let hop = 0; hop < 3; hop++) {
        const res = await fetch(url, {
          redirect: 'manual',
          headers: { 'User-Agent': 'Shelfwise library app', Accept: 'application/json' },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
        if (res.status >= 300 && res.status < 400) {
          await res.body?.cancel()
          const next = new URL(res.headers.get('location') ?? '', url)
          if (next.protocol !== 'https:' || !(next.hostname === 'openlibrary.org' || next.hostname.endsWith('.openlibrary.org'))) return null
          url = next
          continue
        }
        if (res.status === 404) {
          await res.body?.cancel()
          return null
        }
        if (res.status === 429) {
          await res.body?.cancel()
          throw new ApiException(503, 'Open Library is busy right now. Try again in a minute, or type the details in.')
        }
        if (res.status !== 200) {
          await res.body?.cancel()
          throw new Error(`HTTP ${res.status}`)
        }
        const body = await res.text()
        if (body.length > MAX_BYTES) throw new Error('answer too large')
        return JSON.parse(body) as Json
      }
      return null
    } catch (e) {
      if (e instanceof ApiException) throw e
      console.warn(`Open Library lookup failed: ${(e as Error).message}`)
      throw new ApiException(502, "Open Library didn't answer. Try again in a minute, or type the details in.")
    }
  }
}
