import { buildDictionary, translateText, type Row } from './translate'
import { ROWS } from './dict'

const rows: Row[] = [
  ['Sign in', 'साइन इन करें', 'সাইন ইন করুন'],
  ['books', 'किताबें', 'বই'],
  ['{0} more {1} to reach your goal', 'लक्ष्य तक {0} और {1}', 'লক্ষ্যে আর {0} {1}'],
  ['Delete {0}', '{0} मिटाएँ', '{0} মুছুন'],
  ['Delete copy {0}', 'प्रति {0} मिटाएँ', 'কপি {0} মুছুন'],
  ['{0} of {1} copies on the shelf', 'शेल्फ़ पर {1} में से {0} प्रतियाँ', 'শেলফে {1}টির মধ্যে {0}টি কপি'],
]

describe('translateText', () => {
  const hi = buildDictionary(rows, 1)
  const bn = buildDictionary(rows, 2)

  it('translates known phrases and keeps the spaces around them', () => {
    expect(translateText(hi, 'Sign in')).toBe('साइन इन करें')
    expect(translateText(bn, '  Sign in ')).toBe('  সাইন ইন করুন ')
  })

  it('fills patterns, reordering the parts and translating parts it knows', () => {
    expect(translateText(hi, '3 of 5 copies on the shelf')).toBe('शेल्फ़ पर 5 में से 3 प्रतियाँ')
    expect(translateText(hi, '2 more books to reach your goal')).toBe('लक्ष्य तक 2 और किताबें')
  })

  it('prefers the most specific pattern', () => {
    expect(translateText(hi, 'Delete copy B-0001')).toBe('प्रति B-0001 मिटाएँ')
    expect(translateText(hi, 'Delete Pride and Prejudice')).toBe('Pride and Prejudice मिटाएँ')
  })

  it('leaves unknown text alone', () => {
    expect(translateText(hi, 'Pride and Prejudice')).toBeNull()
    expect(translateText(hi, '42')).toBeNull()
  })
})

describe('the dictionary', () => {
  const marks = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join()

  it('keeps every placeholder in both languages', () => {
    for (const [en, hi, bn] of ROWS) {
      expect(marks(hi), en).toBe(marks(en))
      expect(marks(bn), en).toBe(marks(en))
    }
  })

  it('has Hindi and Bengali for every row', () => {
    for (const [en, hi, bn] of ROWS) {
      const brandOnly = hi === en && bn === en
      if (brandOnly) continue
      expect(/[ऀ-ॿ]/.test(hi), `Hindi for ${en}`).toBe(true)
      expect(/[ঀ-৿]/.test(bn), `Bengali for ${en}`).toBe(true)
    }
  })

  it('translates the navigation', () => {
    const hi = buildDictionary(ROWS, 1)
    const bn = buildDictionary(ROWS, 2)
    for (const label of ['Discover', 'Browse', 'Paid books', 'My shelf', 'Goals', 'My account', 'Sign in']) {
      expect(translateText(hi, label), label).not.toBeNull()
      expect(translateText(bn, label), label).not.toBeNull()
    }
  })
})
