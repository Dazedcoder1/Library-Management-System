/**
 * Highlights in the reader. A place in the book is a block (the character offset where the block starts, kept
 * in its data-o attribute) and a character inside that block's text as the reader shows it, so a highlight stays
 * put whatever the font, size or screen.
 */
import type { HighlightColor } from '../api/types'

export interface Anchor {
  startBlock: number
  startChar: number
  endBlock: number
  endChar: number
  quote: string
}

export interface Painted extends Omit<Anchor, 'quote'> {
  id: number
  color: HighlightColor
}

export const COLORS: { id: HighlightColor; label: string; swatch: string }[] = [
  { id: 'yellow', label: 'Yellow', swatch: '#facc15' },
  { id: 'green', label: 'Green', swatch: '#4ade80' },
  { id: 'blue', label: 'Blue', swatch: '#60a5fa' },
  { id: 'pink', label: 'Pink', swatch: '#f472b6' },
]

/** The block element (a direct child of the page that has data-o) holding a node. */
function blockOf(root: HTMLElement, node: Node): HTMLElement | null {
  let el: Node | null = node
  while (el && el.parentNode !== root) el = el.parentNode
  return el instanceof HTMLElement && el.dataset.o !== undefined ? el : null
}

/** How many characters of the block's text come before a point in it. */
function charsBefore(block: HTMLElement, node: Node, offset: number): number {
  const r = document.createRange()
  r.setStart(block, 0)
  r.setEnd(node, offset)
  return r.toString().length
}

/** Where the selection is, if it is inside the page and not empty. */
export function anchorFromSelection(root: HTMLElement, sel: Selection | null): Anchor | null {
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null
  const range = sel.getRangeAt(0)
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null
  let start = blockOf(root, range.startContainer)
  let end = blockOf(root, range.endContainer)
  if (!start || !end) return null
  let startChar = charsBefore(start, range.startContainer, range.startOffset)
  let endChar = charsBefore(end, range.endContainer, range.endOffset)
  // A selection that ends at the very start of a block really ends with the block before.
  if (endChar === 0 && end !== start && end.previousElementSibling instanceof HTMLElement) {
    end = end.previousElementSibling
    endChar = (end.textContent ?? '').length
  }
  if (startChar >= (start.textContent ?? '').length && start !== end && start.nextElementSibling instanceof HTMLElement) {
    start = start.nextElementSibling
    startChar = 0
  }
  const quote = range.toString().replace(/\s+/g, ' ').trim()
  if (!quote) return null
  const startBlock = Number(start.dataset.o)
  const endBlock = Number(end.dataset.o)
  if (endBlock < startBlock || (endBlock === startBlock && endChar <= startChar)) return null
  return { startBlock, startChar, endBlock, endChar, quote: quote.slice(0, 5000) }
}

/** Takes away the highlight marks, leaving the text as it was. */
export function clearHighlights(root: HTMLElement) {
  root.querySelectorAll('mark.hl').forEach((m) => {
    const parent = m.parentNode
    if (!parent) return
    while (m.firstChild) parent.insertBefore(m.firstChild, m)
    parent.removeChild(m)
    parent.normalize()
  })
}

/** Marks every highlight that falls on the blocks laid out in root. */
export function paintHighlights(root: HTMLElement, list: Painted[]) {
  clearHighlights(root)
  if (!list.length) return
  const blocks = (Array.from(root.children) as HTMLElement[]).filter((b) => b.dataset.o !== undefined)
  for (const h of list) {
    for (const block of blocks) {
      const o = Number(block.dataset.o)
      if (o < h.startBlock || o > h.endBlock) continue
      const from = o === h.startBlock ? h.startChar : 0
      const to = o === h.endBlock ? h.endChar : Infinity
      wrap(block, from, to, h)
    }
  }
}

function wrap(block: HTMLElement, from: number, to: number, h: Painted) {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  const parts: { node: Text; a: number; b: number }[] = []
  let pos = 0
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const len = n.data.length
    const a = Math.max(from, pos)
    const b = Math.min(to, pos + len)
    if (a < b) parts.push({ node: n, a: a - pos, b: b - pos })
    pos += len
    if (pos >= to) break
  }
  for (const { node, a, b } of parts) {
    let target = node
    if (a > 0) target = target.splitText(a)
    if (b - a < target.data.length) target.splitText(b - a)
    const mark = document.createElement('mark')
    mark.className = `hl hl-${h.color}`
    mark.dataset.h = String(h.id)
    target.parentNode!.insertBefore(mark, target)
    mark.appendChild(target)
  }
}

/** Notes for one book as plain text, to copy or keep. */
export function notesText(title: string, authors: string, list: { quote: string; note: string | null }[]): string {
  const lines = [`${title}${authors ? ` by ${authors}` : ''}`, '']
  for (const h of list) {
    lines.push(`“${h.quote}”`)
    if (h.note) lines.push(`Note: ${h.note}`)
    lines.push('')
  }
  return lines.join('\n').trim() + '\n'
}

/** Splits text into lines that fit a width on a canvas. */
function lines(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width > width && line) {
      out.push(line)
      line = word
    } else line = next
  }
  if (line) out.push(line)
  return out
}

/**
 * A square picture of a quote, with the book's title and author, to share. Long quotes get a smaller font and
 * are cut with an ellipsis so the picture stays readable.
 */
export async function quotePicture(opts: { quote: string; title: string; authors: string; font: string; paper: string; ink: string; accent: string; muted: string }): Promise<Blob> {
  const size = 1080
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = opts.paper
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = opts.accent
  ctx.fillRect(96, 120, 10, 70)
  const pad = 120
  const width = size - pad * 2
  let quote = opts.quote.replace(/\s+/g, ' ').trim()
  let fontSize = 64
  let text: string[] = []
  for (; fontSize >= 34; fontSize -= 4) {
    ctx.font = `${fontSize}px ${opts.font}`
    text = lines(ctx, `“${quote}”`, width)
    if (text.length * fontSize * 1.38 <= 640) break
  }
  const maxLines = Math.floor(640 / (fontSize * 1.38))
  if (text.length > maxLines) {
    text = text.slice(0, maxLines)
    let last = text[maxLines - 1]
    while (ctx.measureText(`${last}…”`).width > width && last.includes(' ')) last = last.slice(0, last.lastIndexOf(' '))
    text[maxLines - 1] = `${last}…”`
    quote = text.join(' ')
  }
  ctx.fillStyle = opts.ink
  ctx.textBaseline = 'top'
  const top = 240 + (640 - text.length * fontSize * 1.38) / 2
  text.forEach((l, i) => ctx.fillText(l, pad, top + i * fontSize * 1.38))
  ctx.font = `600 34px ${opts.font}`
  ctx.fillStyle = opts.ink
  const title = lines(ctx, opts.title, width)[0] ?? ''
  ctx.fillText(title, pad, 930)
  ctx.font = `30px ${opts.font}`
  ctx.fillStyle = opts.muted
  ctx.fillText(lines(ctx, opts.authors, width - 220)[0] ?? '', pad, 978)
  ctx.font = '600 26px system-ui, sans-serif'
  ctx.fillStyle = opts.accent
  ctx.textAlign = 'right'
  ctx.fillText('Shelfwise', size - pad, 982)
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No picture'))), 'image/png'))
}

/** Shares a picture where the device can, and otherwise downloads it. */
export async function shareOrDownload(blob: Blob, name: string): Promise<'shared' | 'saved'> {
  const file = new File([blob], name, { type: 'image/png' })
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file] })
      return 'shared'
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'shared'
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  return 'saved'
}
