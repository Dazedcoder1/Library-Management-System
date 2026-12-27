/** What a scan field expects, so a code from the wrong label can be caught before it's used. */
export type CodeKind = 'card' | 'copy' | 'isbn' | 'any'

const CARD = /^LIB-?\d{3,}$/i
const TX = /^TX-?\d{1,12}$/i

/** True for a valid ISBN-10 or ISBN-13, checksum included. Hyphens and spaces are ignored. */
export function isIsbn(raw: string) {
  const s = raw.replace(/[\s-]/g, '').toUpperCase()
  if (/^\d{13}$/.test(s)) {
    const sum = [...s].reduce((t, d, i) => t + Number(d) * (i % 2 ? 3 : 1), 0)
    return sum % 10 === 0
  }
  if (/^\d{9}[\dX]$/.test(s)) {
    const sum = [...s].reduce((t, d, i) => t + (d === 'X' ? 10 : Number(d)) * (10 - i), 0)
    return sum % 11 === 0
  }
  return false
}

function looksLike(code: string): string | null {
  if (CARD.test(code)) return 'a library card'
  if (TX.test(code)) return 'a transaction receipt'
  if (isIsbn(code)) return "a book's ISBN"
  if (/^https?:\/\//i.test(code)) return 'a web address'
  return null
}

/**
 * Checks a scanned code against what the field expects. Returns null when it fits, or a sentence saying why it may be
 * the wrong label, so the person can scan again or use it anyway.
 */
export function checkCode(kind: CodeKind, raw: string): string | null {
  const code = raw.trim()
  if (!code) return 'Nothing was read.'
  if (kind === 'any') return null
  const seen = looksLike(code)
  switch (kind) {
    case 'card':
      if (CARD.test(code)) return null
      return seen ? `This looks like ${seen}, not a library card.` : "This doesn't look like a library card number (LIB- and digits)."
    case 'isbn':
      if (isIsbn(code)) return null
      return seen ? `This looks like ${seen}, not an ISBN.` : "This isn't a valid ISBN. The ISBN barcode is usually on the back cover, above the price."
    case 'copy':
      if (code.length > 30) return 'This is longer than any copy barcode.'
      return seen ? `This looks like ${seen}, not a copy barcode.` : null
  }
}
