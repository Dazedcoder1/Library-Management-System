// Builds backend/src/main/resources/catalog/gutenberg-books.json: about 1000 public-domain English books
// from Project Gutenberg, spread across the library's genres. Metadata comes from the Gutendex API
// (https://gutendex.com), which mirrors Project Gutenberg's catalogue and sorts by popularity.
//
//   node scripts/catalog/fetch-gutenberg.mjs [target=1000]
//
// No dependencies; needs Node 20+ for fetch.
import { writeFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const TARGET = Number(process.argv[2] ?? 1000)
const API = 'https://gutendex.com/books/'
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../backend/src/main/resources/catalog/gutenberg-books.json')

// Genre, its share of the catalogue, and Gutendex topic searches (they match subjects and bookshelves).
// Specific genres come first, so a book lands in the most specific genre that claims it.
const GENRES = [
  ['Science Fiction', 60, ['science fiction']],
  ['Fantasy', 45, ['fantasy', 'fairy tales']],
  ['Horror', 35, ['horror', 'ghost stories', 'gothic fiction']],
  ['Mystery', 60, ['detective and mystery', 'mystery fiction']],
  ['Thriller', 30, ['spy stories', 'suspense', 'thrillers']],
  ['Romance', 50, ['love stories', 'romance']],
  ['Historical Fiction', 45, ['historical fiction']],
  ['Adventure', 55, ['adventure stories', 'sea stories', 'western stories']],
  ['Comics', 10, ['comic books', 'cartoons', 'caricatures']],
  ["Children's", 55, ["children's literature", 'juvenile fiction', "children's stories"]],
  ['Young Adult', 25, ['school stories', 'bildungsromans', 'coming of age']],
  ['Poetry', 50, ['poetry']],
  ['Drama', 40, ['drama', 'tragedies', 'comedies']],
  ['Humor', 30, ['humor', 'satire', 'humorous stories']],
  ['Biography', 50, ['biography', 'autobiographies', 'memoirs']],
  ['Philosophy', 50, ['philosophy', 'ethics']],
  ['Self-Help', 25, ['self-help', 'success', 'conduct of life']],
  ['Business', 25, ['economics', 'business', 'finance']],
  ['Programming', 5, ['computers', 'computer']],
  ['Technology', 25, ['technology', 'engineering', 'inventions']],
  ['Science', 50, ['science', 'astronomy', 'natural history', 'mathematics', 'physics', 'biology']],
  ['History', 60, ['history']],
  ['Classics', 60, ['classics of literature', 'best books ever listings']],
  ['Fiction', 60, ['fiction', 'novels', 'short stories']],
]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function getJson(url, tries = 6) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(90_000),
        headers: { 'User-Agent': 'shelfwise-catalog-builder' },
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.json()
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${e.message}`)
      await sleep(3000 * i)
    }
  }
}

/** Gutenberg writes "Doyle, Arthur Conan"; this gives "Arthur Conan Doyle". */
function person(name) {
  const parts = name.replace(/\s*\(.*?\)\s*/g, ' ').trim().split(', ')
  return parts.length === 2 ? `${parts[1]} ${parts[0]}` : name.trim()
}

const clean = (s) => s.replace(/\s+/g, ' ').trim()

function toBook(r, genre) {
  const [main, ...rest] = r.title.split(/[\r\n]+|: | ; /)
  const title = clean(main).slice(0, 250)
  const sub = rest.length ? clean(rest.join(': ')).slice(0, 250) : null
  const authors = (r.authors.length ? r.authors.map((a) => person(a.name)) : ['Anonymous']).join(', ').slice(0, 490)
  let summary = clean((r.summaries?.[0] ?? '').replace(/\(This is an automatically generated summary\.\)/i, ''))
  if (summary.length > 900) {
    const cut = summary.lastIndexOf('. ', 900)
    summary = cut > 200 ? summary.slice(0, cut + 1) : summary.slice(0, 900)
  }
  const tags = [
    ...new Set(
      r.subjects
        .map((s) => s.split(' -- ')[0].replace(/\(.*?\)/g, '').split(',')[0].trim())
        .filter((s) => s && s.length <= 40),
    ),
  ].slice(0, 4)
  const cover = r.formats?.['image/jpeg'] ?? null
  return {
    gutenbergId: r.id,
    title,
    subtitle: sub && sub !== title ? sub : null,
    authors,
    genre,
    tags,
    description: summary || null,
    coverUrl: cover && cover.startsWith('https://www.gutenberg.org/') ? cover : null,
    downloads: r.download_count ?? 0,
  }
}

async function collect(genre, topics, want) {
  const list = []
  for (const topic of topics) {
    let url = `${API}?languages=en&copyright=false&topic=${encodeURIComponent(topic)}`
    for (let page = 0; url && page < 8 && list.length < want; page++) {
      const data = await getJson(url)
      for (const r of data.results) {
        if (r.media_type !== 'Text' || r.copyright || !r.languages.includes('en')) continue
        if (list.some((b) => b.gutenbergId === r.id)) continue
        list.push(toBook(r, genre))
      }
      url = data.next
    }
    if (list.length >= want) break
  }
  return list
}

const chosen = new Map() // gutenberg id -> book
const pool = new Map() // genre -> candidates in popularity order
const scale = TARGET / GENRES.reduce((n, g) => n + g[1], 0)

for (const [genre, share, topics] of GENRES) {
  const want = Math.round(share * scale)
  const candidates = await collect(genre, topics, want * 3)
  pool.set(genre, candidates)
  let taken = 0
  for (const b of candidates) {
    if (taken >= want) break
    if (chosen.has(b.gutenbergId)) continue
    chosen.set(b.gutenbergId, b)
    taken++
  }
  console.log(`${genre}: ${taken}/${want} (from ${candidates.length} candidates)`)
}

// Top up from the leftovers, one from each genre in turn, until the target is met.
topUp: while (chosen.size < TARGET) {
  let added = false
  for (const candidates of pool.values()) {
    const next = candidates.find((b) => !chosen.has(b.gutenbergId))
    if (!next) continue
    chosen.set(next.gutenbergId, next)
    added = true
    if (chosen.size >= TARGET) break topUp
  }
  if (!added) break
}

const books = [...chosen.values()]
if (books.length < TARGET * 0.9) throw new Error(`Only found ${books.length} books`)
await mkdir(dirname(OUT), { recursive: true })
await writeFile(OUT, '[\n' + books.map((b) => JSON.stringify(b)).join(',\n') + '\n]\n')
const counts = books.reduce((m, b) => ((m[b.genre] = (m[b.genre] ?? 0) + 1), m), {})
console.log(`Wrote ${books.length} books to ${OUT}`)
console.log(Object.entries(counts).map(([g, n]) => `${g} ${n}`).join(', '))
