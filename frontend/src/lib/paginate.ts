/** Splits a book into pages of roughly `perPage` characters, breaking only between paragraphs. */

export interface ReaderBlock {
  kind: 'heading' | 'verse' | 'prose'
  text: string
}

export interface ReaderPage {
  /** Character offset in the book where the page starts. */
  start: number
  blocks: ReaderBlock[]
}

const HEADING = /^(?:(?:CHAPTER|Chapter|BOOK|Book|PART|Part|ACT|Act|SCENE|Scene|LETTER|Letter|STAVE|Stave|CANTO|Canto)\s+[\w.]+.{0,70}|PREFACE|Preface|INTRODUCTION|Introduction|PROLOGUE|Prologue|EPILOGUE|Epilogue|CONCLUSION|[IVXLC]+\.?)$/

function block(raw: string): ReaderBlock {
  const lines = raw.split('\n').map((l) => l.trimEnd())
  const text = lines.join('\n').trim()
  if (lines.length <= 2 && text.length < 80 && HEADING.test(text.replace(/\s+/g, ' '))) return { kind: 'heading', text: text.replace(/\s+/g, ' ') }
  const average = lines.reduce((n, l) => n + l.trim().length, 0) / lines.length
  // Short, ragged lines are verse or a letter's address: keep the line breaks.
  if (lines.length > 1 && average < 48) return { kind: 'verse', text: lines.map((l) => l.trim()).join('\n') }
  return { kind: 'prose', text: lines.map((l) => l.trim()).join(' ').replace(/\s{2,}/g, ' ') }
}

export function paginate(text: string, perPage: number): ReaderPage[] {
  const pages: ReaderPage[] = []
  let current: ReaderPage = { start: 0, blocks: [] }
  let size = 0
  const re = /\n{2,}/g
  let at = 0
  const push = (raw: string, offset: number) => {
    if (!raw.trim()) return
    const b = block(raw)
    // A chapter heading always starts a new page.
    if (current.blocks.length && (b.kind === 'heading' || size + b.text.length > perPage)) {
      pages.push(current)
      current = { start: offset, blocks: [] }
      size = 0
    }
    if (!current.blocks.length) current.start = offset
    current.blocks.push(b)
    size += b.text.length + 40
  }
  for (let m = re.exec(text); m; m = re.exec(text)) {
    push(text.slice(at, m.index), at)
    at = m.index + m[0].length
  }
  push(text.slice(at), at)
  if (current.blocks.length) pages.push(current)
  return pages.length ? pages : [{ start: 0, blocks: [] }]
}

/** The page that holds a character offset. */
export function pageAt(pages: ReaderPage[], offset: number): number {
  let lo = 0
  let hi = pages.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (pages[mid].start <= offset) lo = mid
    else hi = mid - 1
  }
  return lo
}
