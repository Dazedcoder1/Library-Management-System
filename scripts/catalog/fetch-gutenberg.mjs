// Builds server/catalog/gutenberg-books.json: about 10,000 public-domain English books
// from Project Gutenberg, spread across the library's genres and picked by download count.
//
// Metadata comes from Project Gutenberg's own catalogue in RDF form
// (https://www.gutenberg.org/cache/epub/feeds/rdf-files.tar.bz2). Download and unpack it first:
//
//   curl -fsSLo rdf.tar.bz2 https://www.gutenberg.org/cache/epub/feeds/rdf-files.tar.bz2
//   mkdir rdf && tar -xjf rdf.tar.bz2 -C rdf
//   node scripts/catalog/fetch-gutenberg.mjs 10000 rdf
//
// No dependencies; needs Node 20+.
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const TARGET = Number(process.argv[2] ?? 10000)
const RDF_DIR = process.argv[3] ?? 'rdf'
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../server/catalog/gutenberg-books.json')
// Genre, its share of the catalogue, and Gutendex topic searches (they match subjects and bookshelves).
// Specific genres come first, so a book lands in the most specific genre that claims it.
const GENRES = [
  ['Horror', 35, ['horror', 'ghost stories', 'gothic fiction']],
  ['Science Fiction', 60, ['science fiction']],
  ['Fantasy', 45, ['fantasy', 'fairy tales']],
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
  ['Classics', 60, ['classics of literature', 'best books ever listings', 'literature', 'english fiction']],
  ['Fiction', 60, ['fiction', 'novels', 'short stories']],
]


const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITIES[e] ?? m),
  )
const first = (xml, re) => {
  const m = xml.match(re)
  return m ? decode(m[1]).trim() : null
}
const all = (xml, re) => [...xml.matchAll(re)].map((m) => decode(m[1]).trim())

/** Reads one pgNNN.rdf file into the fields we need, or null when it is not a usable book. */
function parseRdf(xml) {
  const id = Number(first(xml, /<pgterms:ebook rdf:about="ebooks\/(\d+)"/))
  if (!id) return null
  const type = first(xml, /<dcterms:type>[\s\S]*?<rdf:value>([^<]*)<\/rdf:value>/)
  if (type && type !== 'Text') return null
  const rights = first(xml, /<dcterms:rights>([^<]*)<\/dcterms:rights>/) ?? ''
  if (/copyright/i.test(rights) && !/public domain/i.test(rights)) return null
  // Every book has to open in the reader, which needs a plain-text edition.
  if (!/text\/plain/.test(xml)) return null
  const languages = all(xml, /<dcterms:language>[\s\S]*?<rdf:value[^>]*>([^<]*)<\/rdf:value>/g)
  if (!languages.includes('en')) return null
  const title = first(xml, /<dcterms:title>([\s\S]*?)<\/dcterms:title>/)
  if (!title) return null
  const creators = [...xml.matchAll(/<dcterms:creator>([\s\S]*?)<\/dcterms:creator>/g)]
    .map((m) => first(m[1], /<pgterms:name>([^<]*)<\/pgterms:name>/))
    .filter(Boolean)
  const subjects = [...xml.matchAll(/<dcterms:subject>([\s\S]*?)<\/dcterms:subject>/g)]
    .filter((m) => m[1].includes('/LCSH'))
    .map((m) => first(m[1], /<rdf:value>([^<]*)<\/rdf:value>/))
    .filter(Boolean)
  const bookshelves = [...xml.matchAll(/<pgterms:bookshelf>([\s\S]*?)<\/pgterms:bookshelf>/g)]
    .map((m) => first(m[1], /<rdf:value>([^<]*)<\/rdf:value>/))
    .filter(Boolean)
    .map((b) => b.replace(/^(Category|Browsing):\s*/i, ''))
  const summary = first(xml, /<pgterms:marc520>([\s\S]*?)<\/pgterms:marc520>/)
  const downloads = Number(first(xml, /<pgterms:downloads[^>]*>(\d+)<\/pgterms:downloads>/) ?? 0)
  const cover = xml.includes(`/cache/epub/${id}/pg${id}.cover.medium.jpg`)
    ? `https://www.gutenberg.org/cache/epub/${id}/pg${id}.cover.medium.jpg`
    : null
  return { id, title, creators, subjects, bookshelves, summary, downloads, cover }
}

async function* rdfFiles(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* rdfFiles(path)
    else if (entry.name.endsWith('.rdf')) yield path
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
  const authors = (r.creators.length ? r.creators.map(person) : ['Anonymous']).join(', ').slice(0, 490)
  let summary = clean((r.summary ?? '').replace(/\(This is an automatically generated summary\.\)/i, ''))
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
  return {
    gutenbergId: r.id,
    title,
    subtitle: sub && sub !== title ? sub : null,
    authors,
    genre,
    tags,
    description: summary || null,
    coverUrl: r.cover,
    downloads: r.downloads,
  }
}

// Leaves out index volumes, magazines, single volumes of longer works, duplicate editions and books almost nobody reads.
const SKIP_TITLE = /\b(index of|complete works|the works of|project gutenberg|widger|bibliography|catalog(ue)? of|magazine|journal|household words|punch,? or)\b|\b(vol\.?|volume|no\.|number|part|issue)\s*([0-9]+|[ivxlc]+)\b/i
// Books Project Gutenberg has no plain-text edition of (mostly maths with equations), so they can't open in the reader.
const NO_PLAIN_TEXT = new Set([38769, 33283, 21076, 5740, 14550])
// Books downloaded fewer times than this in the last 30 days are left out.
const MIN_DOWNLOADS = 20
const key = (r) => `${r.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').slice(0, 6).join(' ')}|${r.creators[0] ?? ''}`

const NONFICTION = new Set(['Biography', 'Philosophy', 'Self-Help', 'Business', 'Programming', 'Technology', 'Science', 'History'])

const records = []
const seen = new Map()
for await (const file of rdfFiles(RDF_DIR)) {
  const r = parseRdf(await readFile(file, 'utf8'))
  if (!r || r.downloads < MIN_DOWNLOADS || SKIP_TITLE.test(r.title) || NO_PLAIN_TEXT.has(r.id)) continue
  const k = key(r)
  const other = seen.get(k)
  if (other && other.downloads >= r.downloads) continue
  seen.set(k, r)
}
records.push(...seen.values())
records.sort((a, b) => b.downloads - a.downloads)
console.log(`Read ${records.length} usable English books from ${RDF_DIR}`)

const norm = (list) => list.join(' | ').toLowerCase().replace(/[-_]+/g, ' ')
const fits = (genre, topics, text) =>
  topics.some((t) => text.includes(t)) && !(NONFICTION.has(genre) && /\bfiction\b|\bnovels?\b|stories/.test(text))

/** A book's genre comes from its library subject headings first, and from Gutenberg's bookshelves only when those say nothing. */
function genreOf(r) {
  for (const list of [r.subjects, r.bookshelves]) {
    const text = norm(list)
    const hit = GENRES.find(([genre, , topics]) => fits(genre, topics, text))
    if (hit) return hit[0]
  }
  return null
}

const byGenre = new Map(GENRES.map(([g]) => [g, []]))
for (const r of records) {
  const genre = genreOf(r)
  if (genre) byGenre.get(genre).push(r)
}

function collect(genre) {
  return byGenre.get(genre).map((r) => toBook(r, genre))
}

const chosen = new Map() // gutenberg id -> book
const pool = new Map() // genre -> candidates in popularity order
const scale = TARGET / GENRES.reduce((n, g) => n + g[1], 0)

for (const [genre, share] of GENRES) {
  const want = Math.round(share * scale)
  const candidates = collect(genre)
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

// Most downloaded first, so the books people are likeliest to open come first everywhere.
const books = [...chosen.values()].sort((a, b) => b.downloads - a.downloads || a.gutenbergId - b.gutenbergId)
if (books.length < TARGET * 0.9) throw new Error(`Only found ${books.length} books`)
await mkdir(dirname(OUT), { recursive: true })
await writeFile(OUT, '[\n' + books.map((b) => JSON.stringify(b)).join(',\n') + '\n]\n')
const counts = books.reduce((m, b) => ((m[b.genre] = (m[b.genre] ?? 0) + 1), m), {})
console.log(`Wrote ${books.length} books to ${OUT}`)
console.log(Object.entries(counts).map(([g, n]) => `${g} ${n}`).join(', '))
