import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { BookFileCard, formatSize } from './BookFiles'
import { tokenStore } from '../api/client'
import type { BookDetail } from '../api/types'
import { memberUser, mockApi, renderApp, staffUser } from '../test/utils'

afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const book = (over: Partial<BookDetail>): BookDetail => ({ id: 7, title: 'Filed Away', file: null, ...over }) as BookDetail

describe('BookFileCard', () => {
  it('lets a member download the book file through a short-lived link', async () => {
    tokenStore.set('member-token')
    const fetchMock = mockApi({
      '/api/auth/me': memberUser,
      '/api/books/7/file': { url: 'https://example.test/signed', name: 'filed-away.pdf', type: 'application/pdf', size: 2048, expiresAt: '2026-12-14T00:15:00Z' },
    })
    renderApp(<BookFileCard book={book({ file: { name: 'filed-away.pdf', type: 'application/pdf', size: 2048 } })} />)

    expect(await screen.findByText('filed-away.pdf')).toBeInTheDocument()
    expect(screen.getByText('PDF · 2 KB')).toBeInTheDocument()
    expect(screen.queryByText('Replace')).not.toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: /Download/ }))
    await waitFor(() => expect(fetchMock.mock.calls.some((c) => String(c[0]) === '/api/books/7/file')).toBe(true))
  })

  it('offers staff an upload when the book has no file', async () => {
    tokenStore.set('staff-token')
    mockApi({ '/api/auth/me': staffUser })
    renderApp(<BookFileCard book={book({})} />)
    expect(await screen.findByRole('button', { name: /Upload file/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Download/ })).not.toBeInTheDocument()
  })

  it('stays hidden from members when there is no file', async () => {
    tokenStore.set('member-token')
    mockApi({ '/api/auth/me': memberUser })
    const { container } = renderApp(<BookFileCard book={book({})} />)
    await waitFor(() => expect(container.textContent).toBe(''))
  })

  it('formats sizes for people', () => {
    expect(formatSize(900)).toBe('900 B')
    expect(formatSize(5 * 1024 * 1024 + 300_000)).toBe('5.3 MB')
  })
})
