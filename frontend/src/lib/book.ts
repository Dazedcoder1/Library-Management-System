/**
 * Turns a Project Gutenberg plain-text book into typeset blocks for the reader:
 * real italics instead of _underscores_, curly quotes and dashes, centred title
 * pages, scene breaks and illustration captions.
 */

export type BlockKind = 'heading' | 'prose' | 'verse' | 'center' | 'break' | 'figure'

export interface Block {
  kind: BlockKind
  text: string
  /** Character offset in the book where the block starts. */
  offset: number
  /** The first paragraph after a heading, which gets a drop cap. */
  lead?: boolean
}

export interface Section {
  /** Character offset where the section starts. */
  start: number
  blocks: Block[]
  chars: number
}

const HEADING =
  /^(?:(?:CHAPTER|Chapter|BOOK|Book|PART|Part|ACT|Act|SCENE|Scene|LETTER|Letter|STAVE|Stave|CANTO|Canto|VOLUME|Volume)\s+[\w.]+.{0,70}|PREFACE|Preface|INTRODUCTION|Introduction|PROLOGUE|Prologue|EPILOGUE|Epilogue|CONCLUSION|Conclusion|CONTENTS|Contents|[IVXLC]+\.?)$/
const BREAK = /^[\s*·•.~\-=_]+$/
const FIGURE = /^\[(?:Illustration|Picture|Image)(?::\s*([\s\S]*?))?\]$/i

/** Curly quotes, real dashes and ellipses. */
export function tidy(s: string): string {
  return s
    .replace(/(\w)--(?=\w)/g, '$1—')
    .replace(/\s?--\s?/g, '—')
    .replace(/\.\s?\.\s?\./g, '…')
    .replace(/(^|[\s([{—\-/])"/g, '$1“')
    .replace(/"/g, '”')
    .replace(/(^|[\s(“])'(?=(?:tis|twas|twere|em|cause|til|round|n)\b)/gi, '$1’')
    .replace(/(^|[\s([{—\-“])'/g, '$1‘')
    .replace(/'/g, '’')
}

function blockFrom(raw: string, offset: number, front = false): Block | null {
  const lines = raw.split('\n').map((l) => l.replace(/\s+$/, '').replace(/\t/g, '    ')).filter((l) => l.trim())
  if (!lines.length) return null
  const flat = lines.map((l) => l.trim()).join(' ').replace(/\s{2,}/g, ' ')

  const figure = FIGURE.exec(flat)
  if (figure) return figure[1]?.trim() ? { kind: 'figure', text: tidy(figure[1].trim()), offset } : null
  if (BREAK.test(flat) && flat.replace(/\s/g, '').length >= 3) return { kind: 'break', text: '⁂', offset }
  if (lines.length <= 2 && flat.length < 80 && HEADING.test(flat)) return { kind: 'heading', text: tidy(flat), offset }

  const indented = lines.every((l) => /^\s{2,}/.test(l))
  const longest = Math.max(...lines.map((l) => l.trim().length))
  const shouting = flat.length < 160 && /[A-Z]/.test(flat) && !/[a-z]{3}/.test(flat.replace(/_/g, ''))
  // Indented or all-capital short lines are a title page, a dedication or a signature.
  // Before the first chapter, short lines are a title page, an epigraph or a publisher's line.
  const titlePage = front && ((lines.length <= 4 && longest < 50) || (lines.length === 1 && longest < 70 && !/[.!?,;:]$/.test(flat)))
  if ((indented && longest < 64) || shouting || titlePage) return { kind: 'center', text: tidy(lines.map((l) => l.trim()).join('\n')), offset }

  const average = lines.reduce((n, l) => n + l.trim().length, 0) / lines.length
  // Short, ragged lines are verse or a letter's address: keep the line breaks.
  if (lines.length > 1 && average < 48) {
    const indent = Math.min(...lines.map((l) => /^ */.exec(l)![0].length))
    return { kind: 'verse', text: tidy(lines.map((l) => l.slice(indent)).join('\n')), offset }
  }
  return { kind: 'prose', text: tidy(flat), offset }
}

/** Splits a book into typeset blocks. */
export function parseBook(text: string): Block[] {
  const blocks: Block[] = []
  const re = /\n[ \t]*\n\s*/g
  let at = 0
  let afterHeading = true
  let seenHeading = false
  const push = (raw: string, offset: number) => {
    const b = blockFrom(raw, offset, !seenHeading && offset < 8000)
    if (!b) return
    if (b.kind === 'heading') afterHeading = seenHeading = true
    else if (b.kind === 'prose' && afterHeading) {
      if (/^[“‘(]?[A-Za-z]/.test(b.text) && b.text.length > 120) b.lead = true
      afterHeading = false
    } else if (b.kind === 'prose' || b.kind === 'verse') afterHeading = false
    blocks.push(b)
  }
  for (let m = re.exec(text); m; m = re.exec(text)) {
    push(text.slice(at, m.index), at)
    at = m.index + m[0].length
  }
  push(text.slice(at), at)
  return blocks
}

/** Groups blocks into sections the reader lays out one at a time. Each chapter starts a new one. */
export function sections(blocks: Block[], maxChars = 30_000): Section[] {
  const out: Section[] = []
  let current: Section | null = null
  for (const b of blocks) {
    const tooBig = current && current.chars + b.text.length > maxChars && b.kind !== 'heading'
    if (!current || (b.kind === 'heading' && current.blocks.some((x) => x.kind !== 'heading')) || tooBig) {
      current = { start: b.offset, blocks: [], chars: 0 }
      out.push(current)
    }
    current.blocks.push(b)
    current.chars += b.text.length + 60
  }
  return out.length ? out : [{ start: 0, blocks: [], chars: 0 }]
}

/** The section that holds a character offset. */
export function sectionAt(list: Section[], offset: number): number {
  let lo = 0
  let hi = list.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (list[mid].start <= offset) lo = mid
    else hi = mid - 1
  }
  return lo
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** A chapter title for the contents list and running heads: "CHAPTER I." reads "Chapter I". */
export function chapterLabel(title: string): string {
  const t = title.replace(/_/g, '').replace(/\s+/g, ' ').trim().replace(/\.$/, '')
  if (/[a-z]/.test(t)) return t
  const words = t.split(' ')
  return words
    .map((w, i) => {
      // Roman numerals after "Chapter", "Book" and the like, or on their own, stay in capitals.
      const numeral = /^[IVXLCDM]+[.:]?$/.test(w) && (words.length === 1 || /^(CHAPTER|BOOK|PART|ACT|SCENE|VOLUME|CANTO|STAVE|LETTER)$/.test(words[i - 1] ?? ''))
      return numeral ? w : w.replace(/[A-Z][A-Z’']*/g, (x) => x[0] + x.slice(1).toLowerCase())
    })
    .join(' ')
}

/** Inline markup: _italics_ and =bold= become real styles. */
export function inline(s: string): string {
  return escape(s)
    // Keep a dash on the line of the word before it.
    .replace(/(\S)—/g, '$1\u2060—')
    .replace(/(^|[^\p{L}\p{N}])_(?=\S)([^_]*?\S)_(?![\p{L}\p{N}])/gu, '$1<em>$2</em>')
    .replace(/(^|[^\p{L}\p{N}])=(?=\S)([^=]*?\S)=(?![\p{L}\p{N}])/gu, '$1<strong>$2</strong>')
    .replace(/_/g, '')
}

/** One section as HTML for the page layout. */
export function sectionHtml(section: Section): string {
  return section.blocks
    .map((b) => {
      const o = ` data-o="${b.offset}"`
      switch (b.kind) {
        case 'heading':
          return `<h2${o}>${inline(b.text.replace(/\.$/, ''))}</h2>`
        case 'center':
          return `<p class="c"${o}>${inline(b.text).replace(/\n/g, '<br>')}</p>`
        case 'verse':
          return `<p class="v"${o}>${inline(b.text)}</p>`
        case 'break':
          return `<p class="b"${o} aria-hidden="true">⁂</p>`
        case 'figure':
          return `<p class="f"${o}>${inline(b.text)}</p>`
        default:
          return `<p${b.lead ? ' class="l"' : ''}${o}>${inline(b.text)}</p>`
      }
    })
    .join('')
}
