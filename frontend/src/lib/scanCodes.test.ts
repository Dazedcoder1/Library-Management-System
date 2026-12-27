import { describe, expect, it } from 'vitest'
import { checkCode, isIsbn } from './scanCodes'

describe('scan code checks', () => {
  it('validates ISBN-10 and ISBN-13 check digits', () => {
    expect(isIsbn('9780143127550')).toBe(true)
    expect(isIsbn('978-0-14-312755-0')).toBe(true)
    expect(isIsbn('9780143127551')).toBe(false)
    expect(isIsbn('0306406152')).toBe(true)
    expect(isIsbn('080442957X')).toBe(true)
    expect(isIsbn('0306406153')).toBe(false)
  })

  it('accepts a library card and flags other labels in the card field', () => {
    expect(checkCode('card', 'LIB-664981')).toBeNull()
    expect(checkCode('card', '9780143127550')).toMatch(/ISBN, not a library card/)
    expect(checkCode('card', 'BC1216272')).toMatch(/doesn't look like a library card/)
  })

  it('flags a card, receipt or ISBN scanned into a copy field, but takes any other copy label', () => {
    expect(checkCode('copy', 'BC1216272')).toBeNull()
    expect(checkCode('copy', 'SHELF-A-0042')).toBeNull()
    expect(checkCode('copy', 'LIB-664981')).toMatch(/library card/)
    expect(checkCode('copy', 'TX-000071')).toMatch(/transaction receipt/)
    expect(checkCode('copy', 'x'.repeat(31))).toMatch(/longer/)
  })

  it('needs a valid ISBN in the ISBN field and takes anything in a free search', () => {
    expect(checkCode('isbn', '9780143127550')).toBeNull()
    expect(checkCode('isbn', 'LIB-664981')).toMatch(/library card, not an ISBN/)
    expect(checkCode('any', 'https://example.com')).toBeNull()
  })
})
