import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import BookEditorPage from './BookEditorPage'
import { tokenStore } from '../api/client'
import type { BookMetadata, IsbnLookup } from '../api/types'
import { mockApi, renderApp, staffUser } from '../test/utils'

afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const DUNE: BookMetadata = {
  title: 'Dune',
  subtitle: null,
  authors: 'Frank Herbert',
  publisher: 'Ace',
  publishedDate: 'September 1990',
  publishedYear: 1990,
  description: 'A desert planet.',
  language: 'English',
  pages: 535,
  coverUrl: 'https://covers.openlibrary.org/b/id/1-L.jpg',
  subjects: ['Science fiction'],
}

const answer = (over: Partial<IsbnLookup> = {}): IsbnLookup => ({
  isbn: '9780441172719',
  provider: 'Open Library',
  found: true,
  metadata: DUNE,
  existing: null,
  ...over,
})

function setup(lookup: IsbnLookup | (() => Response), extra: Record<string, unknown> = {}) {
  tokenStore.set('staff-token')
  const isbn = vi.fn(typeof lookup === 'function' ? lookup : () => lookup)
  mockApi({ '/api/auth/me': staffUser, '/api/isbn/9780441172719': isbn, ...extra })
  return isbn
}

async function fetchFor(value: string) {
  fireEvent.change(await screen.findByRole('textbox', { name: /ISBN/ }), { target: { value } })
  fireEvent.click(screen.getByRole('button', { name: /Fetch details/ }))
}

describe('ISBN lookup in the book editor', () => {
  it('shows what was found and fills the empty fields only after the librarian picks them', async () => {
    setup(answer())
    renderApp(<BookEditorPage />)
    await fetchFor('978-0-441-17271-9')
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('From Open Library. Tick what to use; you can still correct it before saving.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('')
    expect(within(dialog).getByRole('checkbox', { name: /Title/ })).toBeChecked()

    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Pages/ }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use 7 details' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Dune')
    expect(screen.getByRole('textbox', { name: /Authors/ })).toHaveValue('Frank Herbert')
    expect(screen.getByRole('spinbutton', { name: 'Pages' })).toHaveValue(null)
    expect(await screen.findByText('Filled in 7 details. Check them, then save.')).toBeInTheDocument()
  })

  it("never replaces what a book already has unless it's ticked", async () => {
    setup(answer(), {
      '/api/books/5': {
        id: 5,
        isbn: '9780441172719',
        title: 'Dune (old print)',
        subtitle: null,
        authors: 'Frank Herbert',
        publisher: null,
        publishedYear: null,
        genre: 'Science Fiction',
        language: 'English',
        pages: null,
        description: 'Our own blurb.',
        coverUrl: null,
        readUrl: null,
        price: null,
        buyUrl: null,
        tags: [],
        copies: [],
      },
    })
    renderApp(<BookEditorPage />, { route: '/books/5/edit', path: '/books/:id/edit' })
    expect(await screen.findByDisplayValue('Dune (old print)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Fetch details/ }))
    const dialog = await screen.findByRole('dialog')
    const title = within(dialog).getByRole('checkbox', { name: /Title/ })
    expect(title).not.toBeChecked()
    expect(within(dialog).getByText(/Replaces what the form has now: Dune \(old print\)/)).toBeInTheDocument()
    expect(within(dialog).getByRole('checkbox', { name: /Authors/ })).toBeDisabled()
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()

    fireEvent.click(within(dialog).getByRole('button', { name: /^Use \d+ details$/ }))
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Dune (old print)')
    expect(screen.getByRole('textbox', { name: 'Description' })).toHaveValue('Our own blurb.')
    expect(screen.getByRole('textbox', { name: 'Publisher' })).toHaveValue('Ace')
  })

  it('warns when the ISBN is already in the catalogue and offers that book instead', async () => {
    setup(answer({ existing: { id: 9, title: 'Dune', authors: 'Frank Herbert' } }))
    renderApp(<BookEditorPage />)
    await fetchFor('9780441172719')
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('alert')).toHaveTextContent('This ISBN is already in the catalogue as Dune by Frank Herbert.')
    expect(within(dialog).getByRole('link', { name: 'Open that book' })).toHaveAttribute('href', '/books/9')
    expect(within(dialog).getByRole('button', { name: /^Use / })).toBeDisabled()
  })

  it('checks the ISBN before asking, and says when there is no record or the provider fails', async () => {
    const isbn = setup(answer({ found: false, metadata: null }))
    renderApp(<BookEditorPage />)
    await fetchFor('9780441172718')
    expect(await screen.findByText(/the last one is a check digit/)).toBeInTheDocument()
    expect(isbn).not.toHaveBeenCalled()

    await fetchFor('9780441172719')
    expect(await screen.findByText('Open Library has no record for that ISBN. You can type the details in.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('passes on a provider failure so the details can be typed in', async () => {
    setup(
      () =>
        new Response(
          JSON.stringify({ status: 502, error: 'Bad Gateway', message: "Open Library didn't answer. Try again in a minute, or type the details in." }),
          {
            status: 502,
          },
        ),
    )
    renderApp(<BookEditorPage />)
    await fetchFor('9780441172719')
    expect(await screen.findByText("Open Library didn't answer. Try again in a minute, or type the details in.")).toBeInTheDocument()
  })
})
