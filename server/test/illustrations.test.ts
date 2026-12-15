import { describe, expect, it } from 'vitest'
import { illustrationsFromHtml } from '../src/illustrations'

const PAGE = `<!DOCTYPE html><html><head><title>x</title><style>img { width: 100% }</style></head><body>
<section class="pg-boilerplate"><img src="images/cover.jpg" alt="Cover"> The Project Gutenberg eBook</section>
<div>*** START OF THE PROJECT GUTENBERG EBOOK PETER ***</div>
<h1>THE TALE OF <i>PETER</i> RABBIT</h1>
<div class="figcenter"><img src="images/peter08.jpg" width="400" height="300" alt="[Illustration]">
<p class="caption">They lived with their Mother &amp; sisters.</p></div>
<p>Once upon a time there were four little Rabbits,<span class="pagenum"><a id="Page_9">[9]</a></span> and their names were Flopsy.</p>
<p><a href="images/big.jpg"><img src="./images/peter11.png" alt="Mrs. Rabbit"></a></p>
<p>'Now my dears,' said old Mrs. Rabbit one morning.</p>
<img src="images/rule.gif" width="300" height="5" alt="">
<img src="https://example.com/evil.jpg" alt="elsewhere">
<img src="../../other/x.jpg" alt="climb">
<p>The end.</p>
<div>*** END OF THE PROJECT GUTENBERG EBOOK PETER ***</div>
<img src="images/footer.jpg"></body></html>`

describe('pictures from an HTML edition', () => {
  const found = illustrationsFromHtml(PAGE, 14838)

  it('keeps only the pictures in the book itself, on www.gutenberg.org', () => {
    expect(found.map((p) => p.src)).toEqual([
      'https://www.gutenberg.org/cache/epub/14838/images/peter08.jpg',
      'https://www.gutenberg.org/cache/epub/14838/images/peter11.png',
    ])
  })

  it('reads captions, alternative text and the text around each picture', () => {
    expect(found[0].caption).toBe('They lived with their Mother & sisters.')
    expect(found[0].alt).toBe('')
    expect(found[0].before).toBe('THE TALE OF PETER RABBIT')
    expect(found[0].after.startsWith('They lived with their Mother & sisters. Once upon a time')).toBe(true)
    // Printed page numbers aren't part of the text.
    expect(found[0].after).not.toContain('[9]')
    expect(found[1].caption).toBeNull()
    expect(found[1].alt).toBe('Mrs. Rabbit')
    expect(found[1].after.startsWith("'Now my dears,'")).toBe(true)
    expect(found[1].before.endsWith('their names were Flopsy.')).toBe(true)
  })

  it('finds nothing in a page without pictures', () => {
    expect(illustrationsFromHtml('<html><body><p>Just words.</p></body></html>', 1)).toEqual([])
  })
})
