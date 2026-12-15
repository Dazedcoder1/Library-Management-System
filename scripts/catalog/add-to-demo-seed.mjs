#!/usr/bin/env node
// Writes the free Project Gutenberg books into the demo site's sample data.
//
//   node scripts/catalog/add-to-demo-seed.mjs
//
// Reads server/catalog/gutenberg-books.json and writes frontend/src/demo/free-books.json, a compact list
// that the demo turns into books and paper copies when it starts. With ten thousand books, writing every
// book and copy out in full would make the demo slow to load, so each book is one short row:
//
//   [ebook number, title, subtitle, authors, genre, tags, description, has cover (1/0), days since added, copies]
//
// Free books left in frontend/src/demo/seed.json by older runs are taken out of it. Safe to run again.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const catalogPath = resolve(root, 'server/catalog/gutenberg-books.json')
const seedPath = resolve(root, 'frontend/src/demo/seed.json')
const outPath = resolve(root, 'frontend/src/demo/free-books.json')
const PUBLISHER = 'Project Gutenberg'
const DESCRIPTION_LIMIT = 320

// Small seeded random generator, so the output is the same on every run.
let state = 20261214
const rnd = () => {
  state = (state * 1103515245 + 12345) % 2147483648
  return state / 2147483648
}
const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1))

const clip = (s, n) => {
  if (!s || s.length <= n) return s ?? null
  const cut = s.lastIndexOf('. ', n)
  return cut > n / 3 ? s.slice(0, cut + 1) : s.slice(0, n - 1) + '…'
}

const entries = JSON.parse(readFileSync(catalogPath, 'utf8'))

const seed = JSON.parse(readFileSync(seedPath, 'utf8'))
const oldIds = new Set(seed.books.filter((b) => b.publisher === PUBLISHER).map((b) => b.id))
if (oldIds.size) {
  seed.books = seed.books.filter((b) => !oldIds.has(b.id))
  seed.copies = seed.copies.filter((c) => !oldIds.has(c.bookId))
  writeFileSync(seedPath, JSON.stringify(seed) + '\n')
}

const books = entries.map((e) => [
  e.gutenbergId,
  e.title,
  e.subtitle ?? null,
  e.authors,
  e.genre,
  e.tags?.length ? e.tags.join(';') : null,
  clip(e.description, DESCRIPTION_LIMIT),
  e.coverUrl ? 1 : 0,
  int(250, 649),
  int(1, 3),
])

const out = '{"books":[\n' + books.map((b) => JSON.stringify(b)).join(',\n') + '\n]}\n'
writeFileSync(outPath, out)
const kb = Math.round(Buffer.byteLength(out) / 1024)
console.log(`Demo has ${seed.books.length} sample books and ${books.length} free books (${kb} KB).`)
