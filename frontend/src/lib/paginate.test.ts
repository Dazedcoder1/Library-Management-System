import { pageAt, paginate } from './paginate'

const book = [
  'CHAPTER I.',
  'It was a bright cold day in April, and the clocks were\nstriking thirteen. '.repeat(20),
  'The rain it raineth\nevery day\nupon the hill',
  'CHAPTER II.',
  'Another long paragraph of prose. '.repeat(40),
].join('\n\n')

describe('paginate', () => {
  it('starts each chapter on a new page and keeps every word', () => {
    const pages = paginate(book, 800)
    const headings = pages.flatMap((p) => p.blocks).filter((b) => b.kind === 'heading').map((b) => b.text)
    expect(headings).toEqual(['CHAPTER I.', 'CHAPTER II.'])
    for (const p of pages) {
      const i = p.blocks.findIndex((b) => b.kind === 'heading')
      expect(i === -1 || i === 0).toBe(true)
    }
    const words = (s: string) => s.split(/\s+/).filter(Boolean).length
    expect(pages.flatMap((p) => p.blocks).reduce((n, b) => n + words(b.text), 0)).toBe(words(book))
  })

  it('keeps the line breaks in verse and joins wrapped prose', () => {
    const blocks = paginate(book, 100_000)[0].blocks
    expect(blocks.find((b) => b.kind === 'verse')?.text).toBe('The rain it raineth\nevery day\nupon the hill')
    expect(blocks[1].kind).toBe('prose')
    expect(blocks[1].text).not.toContain('\n')
  })

  it('finds the page that holds a place in the book', () => {
    const pages = paginate(book, 800)
    const chapter2 = book.indexOf('CHAPTER II.')
    const at = pageAt(pages, chapter2)
    expect(pages[at].blocks[0].text).toBe('CHAPTER II.')
    expect(pageAt(pages, 0)).toBe(0)
  })
})
