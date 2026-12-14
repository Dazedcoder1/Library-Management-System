import { describe, expect, it } from 'vitest'
import { gzipSync } from 'node:zlib'
import { decodeText } from './server'

describe('decodeText', () => {
  it('unzips a gzipped book text', async () => {
    const text = 'CHAPTER I.\n\nIt is a truth universally acknowledged… ✓\n'
    expect(await decodeText(new Uint8Array(gzipSync(Buffer.from(text, 'utf8'))))).toBe(text)
  })

  it('accepts text the host already unzipped', async () => {
    expect(await decodeText(new TextEncoder().encode('Plain text'))).toBe('Plain text')
  })
})
