// Downloads the texts of the demo site's Project Gutenberg books, so visitors can read them in the
// browser-only demo (which has no server to fetch them).
//
//   node scripts/catalog/fetch-demo-texts.mjs <seed.json> <out dir> [count=all]
//
// Writes <out>/<ebook number>.txt.gz (the book's own text, without Project Gutenberg's licence, gzipped) and
// <out>/index.json, the list of ebook numbers it saved. Files already in <out> are kept, so a cache works;
// plain .txt files from older runs are compressed instead of downloaded again.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const [seedPath, outDir, countArg = 'all'] = process.argv.slice(2)
if (!seedPath || !outDir) {
  console.error('Usage: node fetch-demo-texts.mjs <seed.json> <out dir> [count|all]')
  process.exit(2)
}
const count = countArg === 'all' ? Infinity : Number(countArg)
const seed = JSON.parse(readFileSync(seedPath, 'utf8'))
const URL_RE = /^https:\/\/www\.gutenberg\.org\/ebooks\/(\d{1,8})\/?$/

const picks = seed.books
  .map((b) => ({ b, id: Number(URL_RE.exec(b.readUrl ?? '')?.[1] ?? 0) }))
  .filter((x) => x.id > 0)
  .sort((x, y) => (y.b.loanCount ?? 0) - (x.b.loanCount ?? 0) || x.b.title.localeCompare(y.b.title))
  .filter((x, i, all) => all.findIndex((y) => y.id === x.id) === i)
  .slice(0, count)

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
for (const { b, id } of picks) {
  const file = join(outDir, `${id}.txt.gz`)
  const plain = join(outDir, `${id}.txt`)
  if (existsSync(file)) {
    saved.push(id)
    continue
  }
  if (existsSync(plain)) {
    writeFileSync(file, gz(readFileSync(plain, 'utf8')))
    rmSync(plain)
    changed()
    saved.push(id)
    continue
  }
  const raw = await download(id)
  fetched++
  if (raw) {
    writeFileSync(file, gz(body(raw)))
    changed()
    saved.push(id)
    console.log(`saved ${id} ${b.title}`)
  } else {
    console.warn(`skipped ${id} ${b.title}: no text`)
  }
  await sleep(1000)
}
writeFileSync(join(outDir, 'index.json'), JSON.stringify(saved.sort((a, b) => a - b)))
console.log(`${saved.length} of ${picks.length} texts ready in ${outDir} (${fetched} downloaded this run)`)
