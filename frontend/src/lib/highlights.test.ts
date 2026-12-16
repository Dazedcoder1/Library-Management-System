import { describe, expect, it } from 'vitest'
import { anchorFromSelection, clearHighlights, notesText, paintHighlights } from './highlights'

function page(html: string) {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.appendChild(root)
  return root
}

describe('highlights', () => {
  it('reads a selection as block and character places', () => {
    const root = page('<p data-o="0">It was a <em>dark</em> night.</p><p data-o="40">Rain fell.</p>')
    const em = root.querySelector('em')!.firstChild!
    const rain = root.children[1].firstChild!
    const sel = window.getSelection()!
    const r = document.createRange()
    r.setStart(em, 0)
    r.setEnd(rain, 4)
    sel.removeAllRanges()
    sel.addRange(r)
    const a = anchorFromSelection(root, sel)!
    expect(a).toMatchObject({ startBlock: 0, startChar: 9, endBlock: 40, endChar: 4 })
    expect(a.quote).toContain('dark night.')
    root.remove()
  })

  it('ignores a selection outside the page', () => {
    const root = page('<p data-o="0">Text</p>')
    const other = document.createElement('p')
    other.textContent = 'elsewhere'
    document.body.appendChild(other)
    const sel = window.getSelection()!
    const r = document.createRange()
    r.selectNodeContents(other)
    sel.removeAllRanges()
    sel.addRange(r)
    expect(anchorFromSelection(root, sel)).toBeNull()
    root.remove()
    other.remove()
  })

  it('marks highlights across blocks and inline styles, and clears them', () => {
    const root = page('<p data-o="0">It was a <em>dark</em> night.</p><p data-o="40">Rain fell.</p>')
    paintHighlights(root, [{ id: 7, color: 'green', startBlock: 0, startChar: 9, endBlock: 40, endChar: 4 }])
    const marks = Array.from(root.querySelectorAll('mark.hl'))
    expect(marks.map((m) => m.textContent).join('|')).toBe('dark| night.|Rain')
    expect(marks.every((m) => m.classList.contains('hl-green') && (m as HTMLElement).dataset.h === '7')).toBe(true)
    clearHighlights(root)
    expect(root.querySelectorAll('mark').length).toBe(0)
    expect(root.textContent).toBe('It was a dark night.Rain fell.')
    root.remove()
  })

  it('writes notes as plain text', () => {
    expect(notesText('Emma', 'Jane Austen', [{ quote: 'Hi', note: 'Nice' }, { quote: 'Bye', note: null }])).toBe('Emma by Jane Austen\n\n“Hi”\nNote: Nice\n\n“Bye”\n')
  })
})
