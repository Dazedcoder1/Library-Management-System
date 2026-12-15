// Downloads the texts of the demo site's Project Gutenberg books, so visitors can read them in the
// browser-only demo (which has no server to fetch them).
//
//   node scripts/catalog/fetch-demo-texts.mjs <free-books.json> <out dir> [size limit in MB=800]
//
// Writes <out>/<ebook number>.txt.gz (the book's own text, without Project Gutenberg's licence, gzipped) and
// <out>/index.json, the list of ebook numbers that go on the website. Books are taken most downloaded first
// (the order of free-books.json) until their texts add up to the size limit, because GitHub Pages publishes
// sites of up to 1 GB. Files already in <out> are kept, so a cache works; plain .txt files from older runs are
// compressed instead of downloaded again. Cached texts past the limit stay in <out> but aren't listed.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const [listPath, outDir, limitArg = '800'] = process.argv.slice(2)
if (!listPath || !outDir) {
  console.error('Usage: node fetch-demo-texts.mjs <free-books.json> <out dir> [size limit in MB]')
  process.exit(2)
}
const LIMIT = Number(limitArg) * 1024 * 1024
// Downloading thousands of texts takes hours, so a run can stop after a while (DOWNLOAD_MINUTES) and publish
// what it has. The texts are cached between runs, so the next run carries on where this one stopped.
const DEADLINE = process.env.DOWNLOAD_MINUTES ? Date.now() + Number(process.env.DOWNLOAD_MINUTES) * 60_000 : Infinity
const picks = JSON.parse(readFileSync(listPath, 'utf8')).books
  .map((row) => ({ id: Number(row[0]), title: String(row[1]) }))
  .filter((x, i, all) => x.id > 0 && all.findIndex((y) => y.id === x.id) === i)

const START = /^\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG.*$/im
const END = /^\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG.*$/im
function body(raw) {
  let text = raw.replace(/\r\n?/g, '\n').replace(/^﻿/, '')
  const s = START.exec(text)
  if (s) text = text.slice(s.index + s[0].length)
  const e = END.exec(text)
  if (e) text = text.slice(0, e.index)
  return text.trim() + '\n'
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function download(id) {
  for (const url of [`https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`, `https://www.gutenberg.org/ebooks/${id}.txt.utf-8`]) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, { headers: { 'User-Agent': 'Shelfwise demo build (GitHub Actions)' }, signal: AbortSignal.timeout(60_000) })
        if (res.ok) {
          const text = await res.text()
          if (text.length > 2000 && !text.trimStart().startsWith('<')) return text
        }
        if (res.status === 404) break
      } catch {
        /* try again */
      }
      await sleep(2000 * (attempt + 1))
    }
  }
  return null
}

mkdirSync(outDir, { recursive: true })
const saved = []
const gz = (text) => gzipSync(Buffer.from(text, 'utf8'), { level: 9 })
let fetched = 0
// Tells a GitHub Actions workflow, as soon as anything new is written, that the cache is worth saving,
// even if the run is cancelled before it finishes.
let flagged = false
function changed() {
  if (flagged || !process.env.GITHUB_OUTPUT) return
  appendFileSync(process.env.GITHUB_OUTPUT, 'changed=true\n')
  flagged = true
}
/** The list the website reads; written as the run goes, so a stopped run still leaves a usable list. */
const writeIndex = () => writeFileSync(join(outDir, 'index.json'), JSON.stringify([...saved].sort((a, b) => a - b)))
let total = 0
let full = false
for (const { id, title } of picks) {
  if (total >= LIMIT) {
    full = true
    break
  }
  const file = join(outDir, `${id}.txt.gz`)
  const plain = join(outDir, `${id}.txt`)
  if (!existsSync(file) && existsSync(plain)) {
    writeFileSync(file, gz(readFileSync(plain, 'utf8')))
    rmSync(plain)
    changed()
  }
  if (!existsSync(file) && Date.now() < DEADLINE) {
    const raw = await download(id)
    fetched++
    if (raw) {
      writeFileSync(file, gz(body(raw)))
      changed()
      console.log(`saved ${id} ${title}`)
    } else {
      console.warn(`skipped ${id} ${title}: no text`)
    }
    await sleep(1000)
  }
  if (!existsSync(file)) continue
  const size = statSync(file).size
  if (total + size > LIMIT) {
    full = true
    break
  }
  total += size
  saved.push(id)
  if (saved.length % 50 === 0) writeIndex()
}
writeIndex()
const mb = (n) => `${Math.round(n / 1024 / 1024)} MB`
console.log(`${saved.length} of ${picks.length} texts ready in ${outDir} (${mb(total)}, ${fetched} downloaded this run)`)
if (full) console.log(`Stopped at the ${mb(LIMIT)} limit; the other books are readable in the full app.`)
else if (Date.now() >= DEADLINE && saved.length < picks.length) console.log('Out of time for this run; the next run downloads more.')
