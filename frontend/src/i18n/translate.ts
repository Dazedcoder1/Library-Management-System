/**
 * Pure translation helpers. A row is [English, Hindi, Bengali]. English text
 * with {0}, {1}… is a pattern: the parts in braces are kept (and translated
 * when they are themselves a known phrase), the rest is replaced.
 */
export type Row = readonly [string, string, string]

interface Pattern {
  re: RegExp
  order: number[]
  out: string
  literal: number
}

export interface Dictionary {
  exact: Map<string, string>
  patterns: Pattern[]
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function buildDictionary(rows: readonly Row[], column: 1 | 2): Dictionary {
  const exact = new Map<string, string>()
  const patterns: Pattern[] = []
  for (const row of rows) {
    const en = row[0]
    const out = row[column]
    if (!out) continue
    if (/\{\d\}/.test(en)) {
      const order: number[] = []
      const source = en
        .split(/(\{\d\})/)
        .map((part) => {
          const m = /^\{(\d)\}$/.exec(part)
          if (!m) return escape(part)
          order.push(Number(m[1]))
          return '(.+?)'
        })
        .join('')
      patterns.push({ re: new RegExp(`^${source}$`, 's'), order, out, literal: en.replace(/\{\d\}/g, '').length })
    } else {
      exact.set(en, out)
    }
  }
  // Most specific first, so "Delete copy {0}" wins over "Delete {0}".
  patterns.sort((a, b) => b.literal - a.literal)
  return { exact, patterns }
}

/** The translation of one phrase, without its surrounding spaces, or null. */
function translateCore(dict: Dictionary, text: string): string | null {
  const hit = dict.exact.get(text)
  if (hit !== undefined) return hit
  if (!/[A-Za-z]/.test(text)) return null
  for (const p of dict.patterns) {
    const m = p.re.exec(text)
    if (!m) continue
    const values: string[] = []
    p.order.forEach((index, i) => {
      const part = m[i + 1]
      values[index] = dict.exact.get(part.trim()) ?? part
    })
    return p.out.replace(/\{(\d)\}/g, (_, n: string) => values[Number(n)] ?? '')
  }
  return null
}

/** Translates a whole text, keeping its leading and trailing spaces. Null when unknown. */
export function translateText(dict: Dictionary, text: string): string | null {
  if (text.length > 500) return null
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!
  const core = m[2]
  if (!core) return null
  const out = translateCore(dict, core) ?? translateCore(dict, core.replace(/\s+/g, ' '))
  return out === null ? null : m[1] + out + m[3]
}
