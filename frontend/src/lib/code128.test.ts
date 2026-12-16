import { CODE128_PATTERNS, code128, code128Path } from './code128'

describe('code128', () => {
  it('has a table that follows the standard: 107 different symbols, 11 units each, an even number of bar units', () => {
    expect(new Set(CODE128_PATTERNS).size).toBe(107)
    CODE128_PATTERNS.forEach((p, i) => {
      const w = [...p].map(Number)
      expect(w.reduce((a, b) => a + b, 0), p).toBe(i === 106 ? 13 : 11)
      expect(w.filter((_, j) => j % 2 === 0).reduce((a, b) => a + b, 0) % 2, p).toBe(0)
    })
  })

  it('encodes a card number with start, check and stop', () => {
    const widths = code128('LIB-000123')
    expect(widths.reduce((a, b) => a + b, 0)).toBe(12 * 11 + 13)
    expect(widths.slice(0, 6)).toEqual([2, 1, 1, 2, 1, 4])
    expect(widths.slice(-7)).toEqual([2, 3, 3, 1, 1, 1, 2])
  })

  it('works out the check symbol', () => {
    // Start B (104) plus each character's value times its place: 104 + 48·1 + 42·2 + 42·3 + 17·4 + 18·5 + 19·6 + 35·7 = 879, and 879 mod 103 = 55.
    const widths = code128('PJJ123C')
    const check = widths.slice(-13, -7).join('')
    expect(check).toBe(CODE128_PATTERNS[55])
  })

  it('draws bars with a quiet zone', () => {
    const { d, width } = code128Path('A1')
    expect(width).toBe(20 + 4 * 11 + 13)
    expect(d.startsWith('M10 0h2v40')).toBe(true)
  })

  it('refuses characters a scanner cannot read', () => {
    expect(() => code128('é')).toThrow()
  })
})
