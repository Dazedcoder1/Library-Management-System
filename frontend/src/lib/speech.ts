/**
 * Read-aloud helpers for the reader's listen mode. Speech uses the voices already in the browser or phone,
 * so it costs nothing and works offline with on-device voices.
 */
import type { Block } from './book'

export const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2]

/** The words of a block as they should be spoken: no markup, no ornaments. Pictures read their caption. */
export function spokenText(b: Block): string {
  if (b.kind === 'break') return ''
  return b.text
    .replace(/\[(?:Illustration|Picture|Image):?\s*/gi, '')
    .replace(/[_=\]]/g, '')
    .replace(/--/g, ', ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Splits text into pieces of whole sentences, each short enough that browsers don't cut the speech off
 * part way (some stop a single utterance after about 15 seconds).
 */
export function speechChunks(text: string, max = 220): string[] {
  const sentences = text.match(/[^.!?;:]+(?:[.!?;:]+["'”’)\]]*|$)\s*/g) ?? [text]
  const out: string[] = []
  let cur = ''
  const push = () => {
    if (cur.trim()) out.push(cur.trim())
    cur = ''
  }
  for (const s of sentences) {
    if (s.length > max) {
      push()
      // A very long sentence breaks at commas, then at spaces.
      let rest = s
      while (rest.length > max) {
        let cut = rest.lastIndexOf(', ', max)
        if (cut < max / 3) cut = rest.lastIndexOf(' ', max)
        if (cut < max / 3) cut = max
        out.push(rest.slice(0, cut + 1).trim())
        rest = rest.slice(cut + 1)
      }
      cur = rest
    } else if (cur.length + s.length > max) {
      push()
      cur = s
    } else cur += s
  }
  push()
  return out
}

/** Voices for a language, the ones on the device first, then by name. */
export function voicesFor(all: SpeechSynthesisVoice[], lang: string): SpeechSynthesisVoice[] {
  const base = lang.toLowerCase().split('-')[0]
  return all
    .filter((v) => v.lang.toLowerCase().replace('_', '-').split('-')[0] === base)
    .sort((a, b) => Number(b.localService) - Number(a.localService) || a.name.localeCompare(b.name))
}
