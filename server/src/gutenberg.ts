import { ApiException } from './errors'

/** Downloads from Project Gutenberg. Swapped for a fake in tests. */
export interface GutenbergClient {
  /** The plain-text edition, or null when Project Gutenberg has none. */
  fetchText(id: number): Promise<string | null>
  /** The catalogue record (pgNNN.rdf), or null when there is no such book. */
  fetchRdf(id: number): Promise<string | null>
  /** The HTML edition with its pictures, or null when Project Gutenberg has none. */
  fetchHtml(id: number): Promise<string | null>
}

const MAX_BYTES = 12 * 1024 * 1024

/**
 * Downloads from www.gutenberg.org only. Addresses are built from the ebook number, and redirects are followed
 * only while they stay on gutenberg.org, so nothing a user types can make the server call elsewhere.
 */
export class HttpGutenbergClient implements GutenbergClient {
  async fetchText(id: number) {
    for (const url of [
      `https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`,
      `https://www.gutenberg.org/ebooks/${id}.txt.utf-8`,
    ]) {
      const body = await this.get(url)
      if (body !== null) return body
    }
    return null
  }

  fetchRdf(id: number) {
    return this.get(`https://www.gutenberg.org/cache/epub/${id}/pg${id}.rdf`)
  }

  fetchHtml(id: number) {
    return this.get(`https://www.gutenberg.org/cache/epub/${id}/pg${id}-images.html`)
  }

  private async get(start: string): Promise<string | null> {
    let url = new URL(start)
    try {
      for (let hop = 0; hop < 4; hop++) {
        const res = await fetch(url, {
          redirect: 'manual',
          headers: { 'User-Agent': 'Shelfwise library app' },
          signal: AbortSignal.timeout(30_000),
        })
        if (res.status >= 300 && res.status < 400) {
          await res.body?.cancel()
          const location = res.headers.get('location')
          if (!location) return null
          const next = new URL(location, url)
          if (next.protocol !== 'https:' || !(next.hostname === 'gutenberg.org' || next.hostname.endsWith('.gutenberg.org'))) {
            return null
          }
          url = next
          continue
        }
        if (res.status === 404) {
          await res.body?.cancel()
          return null
        }
        if (res.status !== 200) {
          await res.body?.cancel()
          throw new Error(`HTTP ${res.status}`)
        }
        return new TextDecoder('utf-8').decode(await readCapped(res))
      }
      return null
    } catch (e) {
      console.warn(`Couldn't download ${url}: ${(e as Error).message}`)
      throw new ApiException(502, "Project Gutenberg didn't answer. Try again in a minute.")
    }
  }
}

async function readCapped(res: Response): Promise<Uint8Array> {
  const reader = res.body!.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > MAX_BYTES) {
      await reader.cancel()
      throw new Error(`file is larger than ${MAX_BYTES} bytes`)
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

// ---- cleaning up the text ----

const START = /^\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG.*$/im
const END = /^\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG.*$/im
const HEADING = new RegExp(
  '^(?:(?:CHAPTER|Chapter|BOOK|Book|PART|Part|ACT|Act|SCENE|Scene|LETTER|Letter|STAVE|Stave|CANTO|Canto)' +
    '\\s+[\\w.]+.{0,70}|PREFACE|Preface|INTRODUCTION|Introduction|PROLOGUE|Prologue|EPILOGUE|Epilogue|CONCLUSION)\\s*$',
  'gm',
)
/** Headings closer together than this are a table of contents, not the chapters themselves. */
const MIN_CHAPTER_CHARS = 600

/** The book's own text, without Project Gutenberg's header and licence, with plain line endings. */
export function textBody(raw: string): string {
  let text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  if (text.startsWith('﻿')) text = text.slice(1)
  const start = START.exec(text)
  if (start) text = text.slice(start.index + start[0].length)
  const end = END.exec(text)
  if (end) text = text.slice(0, end.index)
  return text.trim() + '\n'
}

export function chapters(body: string): { title: string; offset: number }[] {
  const found: { title: string; offset: number }[] = []
  HEADING.lastIndex = 0
  for (let m = HEADING.exec(body); m; m = HEADING.exec(body)) {
    if (m[0].length === 0) HEADING.lastIndex++
    const at = m.index
    const blankBefore = at === 0 || (at >= 2 && body[at - 1] === '\n' && body[at - 2] === '\n')
    if (blankBefore) found.push({ title: m[0].trim(), offset: at })
  }
  const out: { title: string; offset: number }[] = []
  for (let i = 0; i < found.length; i++) {
    const next = i + 1 < found.length ? found[i + 1].offset : body.length
    if (next - found[i].offset >= MIN_CHAPTER_CHARS) out.push(found[i])
  }
  return out.slice(0, 400)
}

// ---- catalogue records ----

export interface GutenbergRecord {
  id: number
  title: string
  subtitle: string | null
  authors: string
  language: string | null
  genre: string | null
  tags: string[]
  description: string | null
  coverUrl: string | null
  text: boolean
  publicDomain: boolean
}

export const readUrlFor = (id: number) => `https://www.gutenberg.org/ebooks/${id}`

/** Genres in the order they are tried, with the subject words that point to them. Matches scripts/catalog. */
const GENRES: [string, string[]][] = [
  ['Horror', ['horror', 'ghost stories', 'gothic fiction']],
  ['Science Fiction', ['science fiction']],
  ['Fantasy', ['fantasy', 'fairy tales']],
  ['Mystery', ['detective and mystery', 'mystery fiction']],
  ['Thriller', ['spy stories', 'suspense', 'thrillers']],
  ['Romance', ['love stories', 'romance']],
  ['Historical Fiction', ['historical fiction']],
  ['Adventure', ['adventure stories', 'sea stories', 'western stories']],
  ['Comics', ['comic books', 'cartoons', 'caricatures']],
  ["Children's", ["children's literature", 'juvenile fiction', "children's stories"]],
  ['Young Adult', ['school stories', 'bildungsromans', 'coming of age']],
  ['Poetry', ['poetry']],
  ['Drama', ['drama', 'tragedies', 'comedies']],
  ['Humor', ['humor', 'satire', 'humorous stories']],
  ['Biography', ['biography', 'autobiographies', 'memoirs']],
  ['Philosophy', ['philosophy', 'ethics']],
  ['Self-Help', ['self-help', 'success', 'conduct of life']],
  ['Business', ['economics', 'business', 'finance']],
  ['Programming', ['computers', 'computer']],
  ['Technology', ['technology', 'engineering', 'inventions']],
  ['Science', ['science', 'astronomy', 'natural history', 'mathematics', 'physics', 'biology']],
  ['History', ['history']],
  ['Classics', ['classics of literature', 'best books ever listings', 'literature', 'english fiction']],
  ['Fiction', ['fiction', 'novels', 'short stories']],
]
const NONFICTION = new Set(['Biography', 'Philosophy', 'Self-Help', 'Business', 'Programming', 'Technology', 'Science', 'History'])
const FICTIONISH = /\bfiction\b|\bnovels?\b|stories/

export function genreOf(subjects: string[], shelves: string[]): string | null {
  for (const list of [subjects, shelves]) {
    const text = list.join(' | ').toLowerCase().replace(/[-_]+/g, ' ')
    for (const [genre, words] of GENRES) {
      const hit = words.some((w) => text.includes(w))
      if (hit && !(NONFICTION.has(genre) && FICTIONISH.test(text))) return genre
    }
  }
  return null
}

/** "Doyle, Arthur Conan" becomes "Arthur Conan Doyle". */
export function person(name: string): string {
  const n = name.replace(/\s*\(.*?\)\s*/g, ' ').trim()
  const parts = n.split(', ')
  return parts.length === 2 ? `${parts[1]} ${parts[0]}` : n
}

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) => {
    switch (e) {
      case 'amp': return '&'
      case 'lt': return '<'
      case 'gt': return '>'
      case 'quot': return '"'
      case 'apos': return "'"
      default: return String.fromCodePoint(e.startsWith('#x') ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
    }
  })
}

function first(text: string, regex: string): string | null {
  const m = new RegExp(regex).exec(text)
  return m ? decode(m[1]).trim() : null
}

function all(text: string, regex: string): string[] {
  return [...text.matchAll(new RegExp(regex, 'g'))].map((m) => decode(m[1]).trim())
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim()
const cut = (s: string, max: number) => (s.length <= max ? s : s.slice(0, max - 1) + '…')

export function parseRecord(xml: string): GutenbergRecord | null {
  const idText = first(xml, '<pgterms:ebook rdf:about="ebooks/(\\d+)"')
  if (idText === null) return null
  const id = Number(idText)
  const type = first(xml, '<dcterms:type>[\\s\\S]*?<rdf:value>([^<]*)</rdf:value>')
  const rights = first(xml, '<dcterms:rights>([^<]*)</dcterms:rights>') ?? ''
  const rawTitle = first(xml, '<dcterms:title>([\\s\\S]*?)</dcterms:title>') ?? ''
  const split = /[\r\n]+|: | ; /.exec(rawTitle)
  const title = clean(split ? rawTitle.slice(0, split.index) : rawTitle)
  let subtitle: string | null = split ? clean(rawTitle.slice(split.index + split[0].length)) : null
  if (subtitle !== null && (subtitle === '' || subtitle === title)) subtitle = null
  const people: string[] = []
  for (const block of all(xml, '<dcterms:creator>([\\s\\S]*?)</dcterms:creator>')) {
    const name = first(block, '<pgterms:name>([^<]*)</pgterms:name>')
    if (name !== null) people.push(person(name))
  }
  const authors = people.length === 0 ? 'Anonymous' : people.join(', ')
  const languages = all(xml, '<dcterms:language>[\\s\\S]*?<rdf:value[^>]*>([^<]*)</rdf:value>')
  const language = languages.includes('en') ? 'English' : languages[0] ?? null
  const subjects: string[] = []
  for (const block of all(xml, '<dcterms:subject>([\\s\\S]*?)</dcterms:subject>')) {
    if (!block.includes('/LCSH')) continue
    const v = first(block, '<rdf:value>([^<]*)</rdf:value>')
    if (v !== null) subjects.push(v)
  }
  const shelves: string[] = []
  for (const block of all(xml, '<pgterms:bookshelf>([\\s\\S]*?)</pgterms:bookshelf>')) {
    const v = first(block, '<rdf:value>([^<]*)</rdf:value>')
    if (v !== null) shelves.push(v.replace(/^(Category|Browsing):\s*/i, ''))
  }
  const tags: string[] = []
  for (const s of subjects) {
    const t = s.split(' -- ')[0].replace(/\(.*?\)/g, '').split(',')[0].trim()
    if (t !== '' && t.length <= 40 && !tags.includes(t)) tags.push(t)
    if (tags.length === 4) break
  }
  let summary = first(xml, '<pgterms:marc520>([\\s\\S]*?)</pgterms:marc520>')
  if (summary !== null) {
    summary = clean(summary.replace(/\(This is an automatically generated summary\.\)/gi, ''))
    if (summary.length > 3900) summary = summary.slice(0, 3899) + '…'
    if (summary === '') summary = null
  }
  const coverPath = `/cache/epub/${id}/pg${id}.cover.medium.jpg`
  const cover = xml.includes(coverPath) ? `https://www.gutenberg.org${coverPath}` : null
  const r = rights.toLowerCase()
  return {
    id,
    title: cut(title, 255),
    subtitle: subtitle === null ? null : cut(subtitle, 255),
    authors: cut(authors, 500),
    language,
    genre: genreOf(subjects, shelves),
    tags,
    description: summary,
    coverUrl: cover,
    text: type === null || type === 'Text',
    publicDomain: !(r.includes('copyright') && !r.includes('public domain')),
  }
}
