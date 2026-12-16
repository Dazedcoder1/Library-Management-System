import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { AddCopyModal } from './AddCopyModal'
import { tokenStore } from '../../api/client'
import { mockApi, renderApp, staffUser } from '../../test/utils'

afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const dune = { id: 5, title: 'Dune', authors: 'Frank Herbert', coverUrl: null, totalCopies: 2, availableCopies: 0 }

describe('AddCopyModal', () => {
  it('finds a title and adds copies to it, then shows the new barcodes', async () => {
    tokenStore.set('t')
    const fetchMock = mockApi({
      '/api/auth/me': staffUser,
      '/api/books': (url: URL) => ({ content: url.searchParams.get('q') === 'dune' ? [dune] : [], page: 0, size: 6, totalElements: 1, totalPages: 1 }),
      'POST /api/books/5/copies': [
        { id: 31, barcode: 'BC-000031', status: 'AVAILABLE', shelfLocation: 'A3', acquiredAt: '2026-12-16T00:00:00Z' },
        { id: 32, barcode: 'BC-000032', status: 'AVAILABLE', shelfLocation: 'A3', acquiredAt: '2026-12-16T00:00:00Z' },
      ],
    })
    renderApp(<AddCopyModal open onClose={() => {}} />)

    expect(screen.getByRole('button', { name: 'Add copies' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Title, author or ISBN'), { target: { value: 'dune' } })
    fireEvent.click(await screen.findByRole('button', { name: /Dune/ }))
    fireEvent.change(screen.getByLabelText('How many copies'), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText('Shelf location (optional)'), { target: { value: 'A3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add copies' }))

    expect(await screen.findByText('BC-000032')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open the book' })).toHaveAttribute('href', '/books/5')
    const post = fetchMock.mock.calls.find(([u, init]) => String(u).endsWith('/api/books/5/copies') && init?.method === 'POST')
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ count: 2, shelfLocation: 'A3' })
  })

  it('offers to register a title the catalogue does not have', async () => {
    tokenStore.set('t')
    mockApi({ '/api/auth/me': staffUser, '/api/books': { content: [], page: 0, size: 6, totalElements: 0, totalPages: 0 } })
    renderApp(<AddCopyModal open onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Title, author or ISBN'), { target: { value: 'nothing like it' } })
    await waitFor(() => expect(screen.getByRole('link', { name: 'Register it as a new book' })).toHaveAttribute('href', '/books/new'))
  })
})
