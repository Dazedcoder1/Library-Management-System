import { getLang, setLang } from '.'

const tick = () => new Promise((r) => setTimeout(r, 0))

describe('the page translator', () => {
  afterEach(async () => {
    await setLang('en')
    document.body.innerHTML = ''
    localStorage.clear()
  })

  it('translates the page, follows changes and switches back to English', async () => {
    document.body.innerHTML = `
      <button id="b">Sign in</button>
      <input id="q" placeholder="Search books" />
      <p id="c"></p>
      <div class="book"><p id="t">Sign in</p></div>`
    const c = document.getElementById('c')!
    for (const part of ['3', ' of ', '5', ' copies on the shelf']) c.appendChild(document.createTextNode(part))

    await setLang('hi')
    expect(getLang()).toBe('hi')
    expect(document.documentElement.lang).toBe('hi')
    expect(document.getElementById('b')!.textContent).toBe('साइन इन करें')
    expect(document.getElementById('q')!.getAttribute('placeholder')).toBe('किताबें खोजें')
    expect(c.textContent).toBe('शेल्फ़ पर 5 में से 3 प्रतियाँ')
    // The book's own text is never touched.
    expect(document.getElementById('t')!.textContent).toBe('Sign in')

    // The app changes a number: the phrase is translated again.
    c.childNodes[0].nodeValue = '4'
    await tick()
    expect(c.textContent).toBe('शेल्फ़ पर 5 में से 4 प्रतियाँ')

    // New elements are translated as they appear.
    const added = document.createElement('span')
    added.textContent = 'Sign out'
    document.body.appendChild(added)
    await tick()
    expect(added.textContent).toBe('साइन आउट करें')

    await setLang('bn')
    expect(document.getElementById('b')!.textContent).toBe('সাইন ইন করুন')
    expect(c.textContent).toBe('শেলফে 5টির মধ্যে 4টি কপি')

    await setLang('en')
    expect(document.documentElement.lang).toBe('en')
    expect(document.getElementById('b')!.textContent).toBe('Sign in')
    expect(document.getElementById('q')!.getAttribute('placeholder')).toBe('Search books')
    expect(c.textContent).toBe('4 of 5 copies on the shelf')
    expect(added.textContent).toBe('Sign out')
    expect(localStorage.getItem('shelfwise.lang')).toBe('en')
  })
})
