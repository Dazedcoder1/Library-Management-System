import { describe, expect, it } from 'vitest'
import { speechChunks, spokenText, voicesFor } from './speech'

describe('listen mode text', () => {
  it('speaks words without markup', () => {
    expect(spokenText({ kind: 'prose', text: 'It was _very_ cold--and =dark=.', offset: 0 })).toBe('It was very cold, and dark.')
    expect(spokenText({ kind: 'break', text: '* * *', offset: 0 })).toBe('')
    expect(spokenText({ kind: 'figure', text: '[Illustration: The rabbit]', offset: 0 })).toBe('The rabbit')
  })

  it('splits long text at sentence ends', () => {
    const text = 'One sentence here. '.repeat(30)
    const parts = speechChunks(text, 100)
    expect(parts.length).toBeGreaterThan(4)
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(100)
    expect(parts.join(' ')).toBe(text.trim())
  })

  it('splits a very long sentence at commas or spaces', () => {
    const text = 'word, '.repeat(100) + 'end.'
    const parts = speechChunks(text, 80)
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(81)
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(text.replace(/\s+/g, ' ').trim())
  })

  it('lists on-device voices first', () => {
    const v = (name: string, lang: string, localService: boolean) => ({ name, lang, localService }) as SpeechSynthesisVoice
    const out = voicesFor([v('B', 'en-US', false), v('A', 'en-GB', true), v('H', 'hi-IN', true)], 'en')
    expect(out.map((x) => x.name)).toEqual(['A', 'B'])
  })
})
