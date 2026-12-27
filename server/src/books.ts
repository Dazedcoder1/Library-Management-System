import { randomInt } from 'node:crypto'
import type { Db, Row } from './db'
import { count, one } from './db'
import type { User } from './context'
import { conflict, notFound } from './errors'
import { cleanIsbn, isbnForms } from './metadata'
import { joinTags, record, releaseCopy, type Settings } from './model'
import type { FileStorage } from './storage'
import { Check, blankToNull } from './validate'

export interface BookInput {
  isbn: string | null
  title: string
  subtitle: string | null
  authors: string
  publisher: string | null
  publishedYear: number | null
  genre: string | null
  language: string | null
  pages: number | null
  description: string | null
  coverUrl: string | null
  tags: string[] | null
  copies: number | null
  shelfLocation: string | null
  readUrl: string | null
  /** In hundredths (paise or cents). Null or 0 means the book is free. */
  price: number | null
  buyUrl: string | null
}

/** Reads a book from a request body (or a CSV row), collecting a message for each field that's wrong. */
export function readBook(v: Check): BookInput {
  return {
    isbn: v.str('isbn', { max: 20, maxMsg: 'ISBN is too long' }),
    title: v.str('title', { required: 'Enter a title', max: 255 })!,
    subtitle: v.str('subtitle', { max: 255 }),
    authors: v.str('authors', { required: 'Enter at least one author', max: 500 })!,
    publisher: v.str('publisher', { max: 255 }),
    publishedYear: v.int('publishedYear', { min: 0, max: 2100, minMsg: 'Enter a valid year', maxMsg: 'Enter a valid year' }),
    genre: v.str('genre', { max: 60 }),
    language: v.str('language', { max: 40 }),
    pages: v.int('pages', { min: 1, max: 100000, minMsg: 'Pages must be positive' }),
    description: v.str('description', { max: 4000, maxMsg: 'Keep the description under 4000 characters' }),
    coverUrl: v.str('coverUrl', { max: 500 }),
    tags: v.strList('tags', 40),
    copies: v.int('copies', { min: 0, max: 50, minMsg: "Copies can't be negative", maxMsg: 'Add at most 50 copies at once' }),
    shelfLocation: v.str('shelfLocation', { max: 60 }),
    readUrl: v.str('readUrl', {
      max: 500, pattern: /^(https?:\/\/[\s\S]*)?$/, patternMsg: 'Enter a web address that starts with http:// or https://',
    }),
    price: v.money('price', { min: 0, minMsg: "The price can't be negative" }),
    buyUrl: v.str('buyUrl', {
      max: 500, pattern: /^(https:\/\/[\s\S]*)?$/, patternMsg: 'Enter a web address that starts with https://',
    }),
  }
}

export function normalizeIsbn(isbn: string | null): string | null {
  if (isbn === null) return null
  const cleaned = isbn.replace(/[^0-9Xx]/g, '').toUpperCase()
  return cleaned === '' ? null : cleaned
}

export function normalizeAuthors(authors: string): string {
  return authors.split(',').map((s) => s.trim()).filter((s) => s !== '').join(', ')
}

/** The columns a book request sets, checking the ISBN isn't already used by another book. */
async function columns(db: Db, b: BookInput, existing: Row | null) {
  const isbn = normalizeIsbn(b.isbn)
  // A valid ISBN-10 and its ISBN-13 are the same book, so either form already saved counts.
  const forms = isbn === null ? [] : cleanIsbn(isbn) ? isbnForms(isbn) : [isbn]
  const others = existing ? ' and id <> $' + (forms.length + 1) : ''
  if (
    isbn !== null &&
    isbn !== existing?.isbn &&
    (await count(db, `select count(*) as n from books where isbn in (${forms.map((_, i) => `$${i + 1}`).join(', ')})${others}`, existing ? [...forms, existing.id] : forms)) > 0
  ) {
    throw conflict('A book with this ISBN is already in the catalogue.')
  }
  return {
    isbn,
    title: b.title.trim(),
    subtitle: blankToNull(b.subtitle),
    authors: normalizeAuthors(b.authors),
    publisher: blankToNull(b.publisher),
    published_year: b.publishedYear,
    genre: blankToNull(b.genre),
    language: blankToNull(b.language),
    pages: b.pages,
    description: blankToNull(b.description),
    cover_url: blankToNull(b.coverUrl),
    read_url: blankToNull(b.readUrl),
    tags: joinTags(b.tags),
    price: b.price ? (b.price / 100).toFixed(2) : null,
    buy_url: b.price ? blankToNull(b.buyUrl) : null,
  }
}

export async function newBarcode(db: Db): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const code = `BC${1000000 + randomInt(9000000)}`
    if ((await count(db, 'select count(*) as n from copies where barcode = $1', [code])) === 0) return code
  }
  throw new Error("Couldn't find a free barcode")
}

/** Adds copies of a book; new copies go straight to anyone waiting in the queue. Returns their ids. */
export async function addCopies(db: Db, bookId: number, n: number, shelfLocation: string | null, s: Settings, now: Date): Promise<number[]> {
  const ids: number[] = []
  for (let i = 0; i < n; i++) {
    const r = await one<{ id: number }>(db,
      "insert into copies (book_id, barcode, status, shelf_location, acquired_at) values ($1, $2, 'AVAILABLE', $3, $4) returning id",
      [bookId, await newBarcode(db), blankToNull(shelfLocation), now])
    ids.push(r!.id)
  }
  for (const id of ids) await releaseCopy(db, id, s, now)
  return ids
}

export async function createBook(db: Db, b: BookInput, actor: User | null, s: Settings, now: Date): Promise<number> {
  const col = await columns(db, b, null)
  const r = await one<{ id: number }>(db,
    `insert into books (isbn, title, subtitle, authors, publisher, published_year, genre, language, pages, description,
       cover_url, read_url, tags, created_at, updated_at, price, buy_url)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $14, $15, $16) returning id`,
    [col.isbn, col.title, col.subtitle, col.authors, col.publisher, col.published_year, col.genre, col.language, col.pages,
      col.description, col.cover_url, col.read_url, col.tags, now, col.price, col.buy_url])
  await addCopies(db, r!.id, b.copies ?? 1, b.shelfLocation, s, now)
  if (actor) await record(db, actor, 'BOOK_ADDED', `added ${col.title} to the catalogue`, now, { type: 'BOOK', id: r!.id })
  return r!.id
}

/** Applies a book request to an existing book. Returns the stored cover to remove, if the cover changed. */
export async function updateBook(db: Db, existing: Row, b: BookInput, now: Date): Promise<string | null> {
  const col = await columns(db, b, existing)
  let coverKey: string | null = existing.cover_key
  let dropKey: string | null = null
  if (coverKey !== null && col.cover_url !== `/api/files/${coverKey}`) {
    dropKey = coverKey
    coverKey = null
  }
  await db.query(
    `update books set isbn = $2, title = $3, subtitle = $4, authors = $5, publisher = $6, published_year = $7, genre = $8,
       language = $9, pages = $10, description = $11, cover_url = $12, read_url = $13, tags = $14, cover_key = $15, updated_at = $16,
       price = $17, buy_url = $18
     where id = $1`,
    [existing.id, col.isbn, col.title, col.subtitle, col.authors, col.publisher, col.published_year, col.genre, col.language,
      col.pages, col.description, col.cover_url, col.read_url, col.tags, coverKey, now, col.price, col.buy_url])
  if ((existing.read_url ?? null) !== col.read_url) await db.query('delete from book_texts where book_id = $1', [existing.id])
  return dropKey
}

/** Deletes a book that has no lending history. Returns its stored files to remove afterwards. */
export async function deleteBook(db: Db, id: number, actor: User, now: Date): Promise<string[]> {
  const b = await one(db, 'select * from books where id = $1 for update', [id])
  if (!b) throw notFound('Book')
  const loans = await one<{ active: number; history: number }>(db,
    `select count(*) filter (where l.status = 'ACTIVE') as active, count(*) filter (where l.status <> 'ACTIVE') as history
     from loans l join copies c on c.id = l.copy_id where c.book_id = $1`, [id])
  if (Number(loans?.active) > 0) throw conflict('Some copies of this book are on loan. Wait until they are returned.')
  if (Number(loans?.history) > 0) throw conflict('This book has lending history. Withdraw its copies instead of deleting it.')
  await db.query('delete from reviews where book_id = $1', [id])
  await db.query('delete from holds where book_id = $1', [id])
  await db.query('delete from copies where book_id = $1', [id])
  await db.query('delete from books where id = $1', [id])
  await record(db, actor, 'BOOK_DELETED', `removed ${b.title} from the catalogue`, now)
  return [b.cover_key, b.file_key].filter((k): k is string => Boolean(k))
}

/** Removes an uploaded cover or book file; a failure is logged, not shown. */
export async function dropStored(storage: FileStorage, keys: (string | null)[]) {
  for (const key of keys) {
    if (!key) continue
    try {
      await storage.delete(key)
    } catch (e) {
      console.warn(`Could not delete stored file ${key}: ${(e as Error).message}`)
    }
  }
}

export async function refreshRating(db: Db, bookId: number) {
  await db.query(
    `update books set rating_avg = coalesce((select avg(rating) from reviews where book_id = $1), 0),
       rating_count = (select count(*) from reviews where book_id = $1) where id = $1`, [bookId])
}
