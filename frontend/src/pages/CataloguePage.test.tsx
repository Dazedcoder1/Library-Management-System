import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { CataloguePage } from './CataloguePage'
import { mockApi, renderApp, staffUser } from '../test/utils'
import { tokenStore } from '../api/client'
import type { BookSummary, Page } from '../api/types'

afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const book = (over: Partial<BookSummary>): BookSummary => ({
  id: 1,
  isbn: null,
  title: 'Book',
  subtitle: null,
  authors: 'Someone',
  genre: 'Fiction',
  language: 'English',
  publishedYear: 2000,
  coverUrl: null,
  totalCopies: 2,
  availableCopies: 1,
  averageRating: 0,
  ratingCount: 0,
  ...over,
})

describe('CataloguePage', () => {
  it('lists books from the API with their availability', async () => {
    const page: Page<BookSummary> = {
      content: [
        book({ id: 1, title: 'The Hobbit', authors: 'J.R.R. Tolkien', availableCopies: 2, totalCopies: 3 }),
        book({ id: 2, title: 'Dune', authors: 'Frank Herbert', availableCopies: 0, totalCopies: 1 }),
      ],
      page: 0,
      size: 24,
      totalElements: 2,
      totalPages: 1,
    }
    const fetchMock = mockApi({
      '/api/books': page,
      '/api/books/genres': [{ genre: 'Fantasy', count: 1 }],
      '/api/settings': {},
    })

    renderApp(<CataloguePage />, { route: '/catalogue?q=tolk&genre=Fantasy', path: '/catalogue' })

    const hobbit = await screen.findByRole('link', { name: /The Hobbit/ })
    expect(hobbit).toHaveAttribute('href', '/books/1')
    expect(screen.getByRole('link', { name: /Dune/ })).toHaveAttribute('href', '/books/2')
    expect(screen.getByText('2 of 3 available')).toBeInTheDocument()
    expect(screen.getByText('All on loan')).toBeInTheDocument()
    expect(screen.getByText('2 titles')).toBeInTheDocument()

    const booksCall = fetchMock.mock.calls.map((c) => String(c[0])).find((u) => u.startsWith('/api/books?'))
    expect(booksCall).toContain('q=tolk')
    expect(booksCall).toContain('genre=Fantasy')
    // Signed-out visitors don't see staff tools.
    expect(screen.queryByText('Add book')).not.toBeInTheDocument()
  })

  it('shows an empty state when nothing matches', async () => {
    mockApi({
      '/api/books': { content: [], page: 0, size: 24, totalElements: 0, totalPages: 0 },
      '/api/books/genres': [],
    })
    renderApp(<CataloguePage />, { route: '/catalogue?q=zzz', path: '/catalogue' })
    expect(await screen.findByText('No books match')).toBeInTheDocument()
  })

  it('checks an import file before importing it', async () => {
    tokenStore.set('staff-token')
    const imports = vi.fn((url: URL) =>
      url.searchParams.get('dryRun') === 'true'
        ? { imported: 2, skipped: 1, errors: ['Row 4: authors - must not be blank'], dryRun: true }
        : { imported: 2, skipped: 1, errors: ['Row 4: authors - must not be blank'] },
    )
    mockApi({
      '/api/auth/me': staffUser,
      '/api/books': { content: [], page: 0, size: 24, totalElements: 0, totalPages: 0 },
      '/api/books/genres': [],
      'POST /api/books/import': imports,
    })
    renderApp(<CataloguePage />, { route: '/catalogue', path: '/catalogue' })
    fireEvent.click(await screen.findByRole('button', { name: /Import/ }))
    const dialog = await screen.findByRole('dialog')
    const input = dialog.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['title,authors\n'], 'books.csv', { type: 'text/csv' })] } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Check the file' }))
    expect(await within(dialog).findByText(/Nothing is saved yet/)).toBeInTheDocument()
    expect(within(dialog).getByText('Row 4: authors - must not be blank')).toBeInTheDocument()
    expect(imports).toHaveBeenCalledTimes(1)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import 2 books' }))
    await waitFor(() => expect(imports).toHaveBeenCalledTimes(2))
    expect((imports.mock.calls[1] as unknown as [URL])[0].searchParams.get('dryRun')).toBeNull()
    expect(await within(dialog).findByText(/Imported/)).toBeInTheDocument()
  })
})
