#!/usr/bin/env node
// Adds the free Project Gutenberg books to the demo site's sample data.
//
//   node scripts/catalog/add-to-demo-seed.mjs
//
// Reads backend/src/main/resources/catalog/gutenberg-books.json (a JSON array, one book per line) and
// rewrites frontend/src/demo/seed.json. Books added by an earlier run are replaced, so it is safe
// to run again after the catalogue changes. Times are stored as offsets from "now" in milliseconds,
// like the rest of the seed.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const catalogPath = resolve(root, 'backend/src/main/resources/catalog/gutenberg-books.json')
const seedPath = resolve(root, 'frontend/src/demo/seed.json')
const DAY = 86_400_000
const PUBLISHER = 'Project Gutenberg'
const DESCRIPTION_LIMIT = 600

// Small seeded random generator, so the output is the same on every run.
let state = 20261214
const rnd = () => {
  state = (state * 1103515245 + 12345) % 2147483648
  return state / 2147483648
}
const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1))

const entries = JSON.parse(readFileSync(catalogPath, 'utf8'))

const seed = JSON.parse(readFileSync(seedPath, 'utf8'))
const oldIds = new Set(seed.books.filter((b) => b.publisher === PUBLISHER).map((b) => b.id))
seed.books = seed.books.filter((b) => !oldIds.has(b.id))
seed.copies = seed.copies.filter((c) => !oldIds.has(c.bookId))

const shelves = [...new Set(seed.copies.map((c) => c.shelfLocation).filter(Boolean))]
const barcodes = new Set(seed.copies.map((c) => c.barcode))
let bookId = Math.max(0, ...seed.books.map((b) => b.id))
let copyId = Math.max(0, ...seed.copies.map((c) => c.id))

const clip = (s, n) => {
  if (!s || s.length <= n) return s ?? null
  const cut = s.lastIndexOf('. ', n)
  return cut > n / 3 ? s.slice(0, cut + 1) : s.slice(0, n - 1) + '…'
}

for (const e of entries) {
  const createdAt = -int(250, 649) * DAY - int(0, DAY - 1)
  const id = ++bookId
  seed.books.push({
    id,
    isbn: null,
    title: e.title,
    subtitle: e.subtitle ?? null,
    authors: e.authors,
    publisher: PUBLISHER,
    publishedYear: null,
    genre: e.genre,
    language: 'English',
    pages: null,
    description: clip(e.description, DESCRIPTION_LIMIT),
    coverUrl: e.coverUrl ?? null,
    readUrl: `https://www.gutenberg.org/ebooks/${e.gutenbergId}`,
    tags: e.tags?.length ? e.tags.join(';') : null,
    loanCount: 0,
    ratingAvg: 0,
    ratingCount: 0,
    createdAt,
    updatedAt: createdAt,
  })
  const copies = int(1, 3)
  for (let i = 0; i < copies; i++) {
    let barcode
    do barcode = `BC${int(1000000, 9999999)}`
    while (barcodes.has(barcode))
    barcodes.add(barcode)
    seed.copies.push({
      id: ++copyId,
      bookId: id,
      barcode,
      status: 'AVAILABLE',
      shelfLocation: shelves.length ? shelves[int(0, shelves.length - 1)] : null,
      acquiredAt: createdAt,
    })
  }
}

writeFileSync(seedPath, JSON.stringify(seed) + '\n')
const kb = Math.round(Buffer.byteLength(JSON.stringify(seed)) / 1024)
console.log(`Demo seed now has ${seed.books.length} books and ${seed.copies.length} copies (${kb} KB).`)
