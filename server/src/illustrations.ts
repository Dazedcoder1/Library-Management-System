/**
 * Finds the pictures in a Project Gutenberg HTML edition (pgNNN-images.html), so the reader can show them in the
 * plain-text edition it lays out. Each picture keeps a little of the text around it; the reader looks for that
 * text in the book to put the picture back in the right place.
 *
 * This file has no imports on purpose: the demo site's build script runs it as it is (scripts/catalog).
 */

export interface Illustration {
  /** The picture on www.gutenberg.org. */
  src: string
  /** Its alternative text, for screen readers. */
  alt: string
  /** The caption printed with it, when there is one. */
  caption: string | null
  /** Up to 120 characters of the book's text just before the picture. */
  before: string
  /** Up to 160 characters of the book's text just after it (its caption first, when it has one). */
  after: string
}

const MAX_PICTURES = 800
const BEFORE = 120
const AFTER = 160
const MAX_CAPTION = 300

const START = /\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG[^*]*\*\*\*/i
const END = /\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG[^*]*\*\*\*/i
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
const BLOCK = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'body',
  'center',
  'dd',
  'div',
  'dl',
  'dt',
  'figcaption',
  'figure',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'li',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'tbody',
  'td',
  'th',
  'tr',
  'ul',
])
/** Containers too large to hold just a picture and its caption. */
const WIDE = new Set(['body', 'section', 'article', 'blockquote', 'td', 'li', 'table', 'tbody', 'tr', 'ul', 'ol', 'dl'])
const PICTURE = /\.(?:jpe?g|png|gif|svg|webp)$/i
/** Alternative text that says nothing about the picture. */
const EMPTY_ALT = /^\s*(?:\[?\s*(?:illustration|image|picture|figure|decoration|ornament|cover)[^\]]*\]?\s*)?$/i

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' '
    }
    const named: Record<string, string> = {
      amp: '&',
      lt: '<',
      gt: '>',
      quot: '"',
      apos: "'",
      nbsp: ' ',
      mdash: '—',
      ndash: '–',
      hellip: '…',
      lsquo: '‘',
      rsquo: '’',
      ldquo: '“',
      rdquo: '”',
      shy: '',
    }
    return named[e.toLowerCase()] ?? whole
  })
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)
  return m ? decode(m[1] ?? m[2] ?? m[3] ?? '') : null
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim()

/** The picture's address on www.gutenberg.org, or null for one that isn't a picture in the book's own folder. */
function pictureUrl(src: string, ebook: number): string | null {
  const s = src.trim().replace(/^\.\//, '')
  const base = `https://www.gutenberg.org/cache/epub/${ebook}/`
  let path: string
  if (s.startsWith(base)) path = s.slice(base.length)
  else if (/^[\w-][\w./-]*$/.test(s)) path = s
  else return null
  if (path.includes('..') || !PICTURE.test(path)) return null
  return base + path
}

/** Every picture in the book's own text, in reading order. */
export function illustrationsFromHtml(html: string, ebook: number): Illustration[] {
  let body = html
  const start = START.exec(body)
  if (start) body = body.slice(start.index + start[0].length)
  const end = END.exec(body)
  if (end) body = body.slice(0, end.index)
  body = body
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|head)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    // Printed page numbers ("[12]") aren't in the plain text.
    .replace(/<span\b[^>]*class\s*=\s*["'][^"']*\bpage?num\b[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, ' ')

  let text = ''
  const stack: string[] = []
  type Found = { src: string; alt: string; before: string; textAt: number; depth: number; done: boolean; captionText: string }
  const found: Found[] = []
  /** Pictures whose caption may still be coming. */
  let open: Found[] = []

  const addText = (t: string) => {
    if (!t) return
    text += t
    for (const p of open) {
      p.captionText += t
      // Text this long is the story going on, not a caption.
      if (p.captionText.length > MAX_CAPTION * 2) p.done = true
    }
    if (open.some((p) => p.done)) open = open.filter((p) => !p.done)
  }

  const re = /<(\/?)([a-zA-Z][\w-]*)\b[^>]*?(\/?)>|<[^>]*>|[^<]+/g
  for (let m = re.exec(body); m; m = re.exec(body)) {
    const whole = m[0]
    if (whole[0] !== '<') {
      addText(decode(whole))
      continue
    }
    const name = (m[2] ?? '').toLowerCase()
    if (!name) continue
    const closing = m[1] === '/'
    if (closing) {
      const at = stack.lastIndexOf(name)
      if (at >= 0) stack.length = at
      if (BLOCK.has(name)) addText(' ')
      // A picture's container has closed: what was printed inside it after the picture is its caption.
      for (const p of open) if (!p.done && stack.length < p.depth) p.done = true
      if (open.some((p) => p.done)) open = open.filter((p) => !p.done)
      continue
    }
    if (name === 'br') addText(' ')
    if (name === 'img') {
      if (found.length >= MAX_PICTURES) continue
      const src = pictureUrl(attr(whole, 'src') ?? '', ebook)
      const width = Number(attr(whole, 'width') ?? NaN)
      const height = Number(attr(whole, 'height') ?? NaN)
      // Tiny pictures are ornaments, rules and the like.
      if (!src || width < 40 || height < 40) continue
      // The nearest ancestor that is a block holds the picture and, often, its caption.
      let depth = stack.length
      while (depth > 0 && !BLOCK.has(stack[depth - 1])) depth--
      const holder = depth > 0 ? stack[depth - 1] : 'body'
      const alt = squash(attr(whole, 'alt') ?? '')
      const p: Found = {
        src,
        alt: EMPTY_ALT.test(alt) ? '' : alt.slice(0, 300),
        before: squash(text.slice(-BEFORE * 3)).slice(-BEFORE),
        textAt: text.length,
        depth,
        done: WIDE.has(holder),
        captionText: '',
      }
      found.push(p)
      if (!p.done) open.push(p)
      continue
    }
    if (BLOCK.has(name)) addText(' ')
    if (!VOID.has(name) && m[3] !== '/') stack.push(name)
  }

  return found.map((p) => {
    const at = p.textAt
    const caption = squash(p.captionText)
    return {
      src: p.src,
      alt: p.alt,
      caption: p.done && caption && caption.length <= MAX_CAPTION && !EMPTY_ALT.test(caption) ? caption : null,
      before: p.before,
      after: squash(text.slice(at, at + AFTER * 3)).slice(0, AFTER),
    }
  })
}
