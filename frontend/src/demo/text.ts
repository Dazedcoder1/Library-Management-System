/** Cleans up a Project Gutenberg plain-text file and finds its chapters. Mirrors the server's GutenbergText. */

const START = /^\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG.*$/im
const END = /^\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG.*$/im
const HEADING =
  /^(?:(?:CHAPTER|Chapter|BOOK|Book|PART|Part|ACT|Act|SCENE|Scene|LETTER|Letter|STAVE|Stave|CANTO|Canto)\s+[\w.]+.{0,70}|PREFACE|Preface|INTRODUCTION|Introduction|PROLOGUE|Prologue|EPILOGUE|Epilogue|CONCLUSION)[ \t]*$/gm
/** Headings closer together than this are a table of contents, not the chapters themselves. */
const MIN_CHAPTER_CHARS = 600

export function textBody(raw: string): string {
  let text = raw.replace(/\r\n?/g, '\n')
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  const start = START.exec(text)
  if (start) text = text.slice(start.index + start[0].length)
  const end = END.exec(text)
  if (end) text = text.slice(0, end.index)
  return text.trim() + '\n'
}

export function textChapters(body: string): { title: string; offset: number }[] {
  const found: { title: string; offset: number }[] = []
  for (const m of body.matchAll(HEADING)) {
    const at = m.index ?? 0
    if (at === 0 || (body[at - 1] === '\n' && body[at - 2] === '\n')) found.push({ title: m[0].trim(), offset: at })
  }
  const chapters = found.filter((c, i) => (i + 1 < found.length ? found[i + 1].offset : body.length) - c.offset >= MIN_CHAPTER_CHARS)
  return chapters.slice(0, 400)
}
