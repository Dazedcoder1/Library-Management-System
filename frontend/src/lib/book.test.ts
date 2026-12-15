import { chapterLabel, inline, parseBook, sectionAt, sectionHtml, sections, tidy } from './book'

const front = [
  '“_The true test is when they buy it a\nsecond time_”',
  '                ALGER SERIES No. 175',
  'Fighting _for_\nFortune',
  '                _By_ ROY FRANKLIN',
  '                [Illustration]',
  'STREET & SMITH CORP.\nPUBLISHERS · NEW YORK',
].join('\n\n')

const book = [
  front,
  'CHAPTER I.',
  'It was a bright cold day in April, and the clocks were\nstriking thirteen. "Well," said he, "it\'s _late_--very late." '.repeat(4),
  '       *       *       *       *       *',
  'The rain it raineth\n  every day\nupon the hill',
  '[Illustration: The boy ran\nto the gate]',
  'CHAPTER II.',
  'Another long paragraph of prose. '.repeat(40),
].join('\n\n')

describe('parseBook', () => {
  const blocks = parseBook(book)

  it('centres a title page and drops bare illustration marks', () => {
    const kinds = blocks.slice(0, 5).map((b) => b.kind)
    expect(kinds).toEqual(['center', 'center', 'center', 'center', 'center'])
    expect(blocks.some((b) => b.text.includes('[Illustration]'))).toBe(false)
  })

  it('finds chapters, scene breaks, verse and captions', () => {
    expect(blocks.filter((b) => b.kind === 'heading').map((b) => b.text)).toEqual(['CHAPTER I.', 'CHAPTER II.'])
    expect(blocks.find((b) => b.kind === 'break')?.text).toBe('⁂')
    expect(blocks.find((b) => b.kind === 'verse' && b.text.startsWith('The rain'))?.text).toBe('The rain it raineth\n  every day\nupon the hill')
    expect(blocks.find((b) => b.kind === 'figure')?.text).toBe('The boy ran to the gate')
  })

  it('marks the first paragraph of a chapter and joins wrapped prose', () => {
    const lead = blocks.find((b) => b.lead)!
    expect(lead.text.startsWith('It was a bright')).toBe(true)
    expect(lead.text).not.toContain('\n')
    expect(blocks.filter((b) => b.lead)).toHaveLength(2)
  })

  it('keeps the offset of every block', () => {
    for (const b of blocks) expect(book.slice(b.offset).trimStart().length).toBeGreaterThan(0)
    expect(book.slice(blocks.find((b) => b.text === 'CHAPTER II.')!.offset).startsWith('CHAPTER II.')).toBe(true)
  })
})

describe('typography', () => {
  it('curls quotes and makes real dashes', () => {
    expect(tidy('"Well," said he, "it\'s late--very late."')).toBe('“Well,” said he, “it’s late—very late.”')
    expect(tidy("'Tis 'quoted' ...")).toBe('’Tis ‘quoted’ …')
  })

  it('turns underscores into italics and escapes HTML', () => {
    expect(inline('_By_ ROY & <b>')).toBe('<em>By</em> ROY &amp; &lt;b&gt;')
    expect(inline('a snake_case word')).toBe('a snakecase word')
    expect(inline('Fighting _for_ Fortune')).toBe('Fighting <em>for</em> Fortune')
  })
})

describe('chapter labels', () => {
  it('reads all-capital titles in title case and keeps roman numerals', () => {
    expect(chapterLabel('CHAPTER I.')).toBe('Chapter I')
    expect(chapterLabel('CHAPTER XIV. A BOYISH CHOICE.')).toBe('Chapter XIV. A Boyish Choice')
    expect(chapterLabel('_Chapter_ Two.')).toBe('Chapter Two')
  })

  it('centres short lines before the first chapter but not the long text after them', () => {
    const kinds = parseBook('Alger Series\n\nClean Adventure Stories for Boys\n\n' + 'The following list does not contain all the books. '.repeat(3)).map((b) => b.kind)
    expect(kinds).toEqual(['center', 'center', 'prose'])
  })

  it('keeps short prose after a chapter as prose', () => {
    expect(parseBook('CHAPTER I.\n\nShe ran.').at(-1)!.kind).toBe('prose')
  })

  it('keeps a dash with the word before it and drops the heading full stop', () => {
    expect(inline('life—a')).toBe('life\u2060—a')
    expect(sectionHtml(sections(parseBook('CHAPTER I.'))[0])).toContain('>CHAPTER I</h2>')
  })
})

describe('sections', () => {
  it('starts each chapter in a new section and finds the section for a place', () => {
    const list = sections(parseBook(book))
    const first = list.map((s) => s.blocks[0].text)
    expect(first.filter((t) => t.startsWith('CHAPTER'))).toEqual(['CHAPTER I.', 'CHAPTER II.'])
    const at = sectionAt(list, book.indexOf('CHAPTER II.'))
    expect(list[at].blocks[0].text).toBe('CHAPTER II.')
    expect(sectionAt(list, 0)).toBe(0)
    expect(sectionHtml(list[at])).toContain('<h2 data-o=')
  })

  it('splits a very long chapter', () => {
    const long = parseBook('CHAPTER I.\n\n' + Array.from({ length: 50 }, () => 'Words and more words. '.repeat(60)).join('\n\n'))
    expect(sections(long, 10_000).length).toBeGreaterThan(5)
  })
})
