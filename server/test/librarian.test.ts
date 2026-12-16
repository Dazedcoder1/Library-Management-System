import { describe, expect, it } from 'vitest'
import { configFromEnv } from '../src/context'
import { searchCatalogue } from '../src/routes/librarian'
import { library, ok } from './support'

describe('the AI librarian', () => {
  const lib = library()

  it('stays off without the library\'s own key', async () => {
    expect(configFromEnv({}).librarian).toBeUndefined()
    expect(configFromEnv({ ANTHROPIC_API_KEY: 'x' }).librarian).toEqual({ model: 'claude-opus-5-5', dailyLimit: 20 })
    expect(configFromEnv({ ANTHROPIC_API_KEY: 'x', LIBRARIAN_MODEL: 'claude-haiku-5-5', LIBRARIAN_DAILY_LIMIT: '5' }).librarian)
      .toEqual({ model: 'claude-haiku-5-5', dailyLimit: 5 })
    expect(ok(await lib.get('/librarian'))).toEqual({ enabled: false, dailyLimit: null })
    const m = await lib.newMember('Ira')
    ok(await lib.post('/librarian', null, { messages: [] }), 401)
    ok(await lib.post('/librarian', m.token, { messages: [] }), 503)
  })

  it('searches the catalogue with loose words, best matches first', async () => {
    await lib.newBook('The Hound of the Baskervilles', 'Arthur Conan Doyle', 'Mystery', 1)
    await lib.newBook('A Study in Scarlet', 'Arthur Conan Doyle', 'Mystery', 1)
    await lib.newBook('Pride and Prejudice', 'Jane Austen', 'Romance', 1)
    const hits = await searchCatalogue(lib.deps.db, { query: 'a detective story by Conan Doyle with a hound' })
    expect(hits[0].title).toBe('The Hound of the Baskervilles')
    expect(hits.map((b) => b.title)).toContain('A Study in Scarlet')
    expect(hits.map((b) => b.title)).not.toContain('Pride and Prejudice')
    const romance = await searchCatalogue(lib.deps.db, { genre: 'romance' })
    expect(romance.map((b) => b.title)).toEqual(['Pride and Prejudice'])
    expect(await searchCatalogue(lib.deps.db, { query: 'zzzz nothing' })).toEqual([])
  })
})
