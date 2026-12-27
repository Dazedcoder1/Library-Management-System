import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import CopiesPage from './CopiesPage'
import { tokenStore } from '../api/client'
import type { InventoryCopy, InventorySummary } from '../api/types'
import { mockApi, renderApp, staffUser } from '../test/utils'

afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const copy = (over: Partial<InventoryCopy>): InventoryCopy => ({
  id: 1,
  barcode: 'BC1000001',
  status: 'AVAILABLE',
  condition: 'GOOD',
  shelfLocation: 'A-1',
  acquiredAt: '2026-01-05T09:00:00Z',
  dueAt: null,
  bookId: 7,
  bookTitle: 'Persuasion',
  bookAuthors: 'Jane Austen',
  isbn: null,
  genre: 'Classics',
  loanCount: 2,
  ...over,
})

const summary: InventorySummary = {
  titles: 12,
  copies: 30,
  byStatus: { AVAILABLE: 20, ON_LOAN: 6, ON_HOLD_SHELF: 1, DAMAGED: 1, LOST: 1, WITHDRAWN: 1 },
  byCondition: { NEW: 4, GOOD: 20, FAIR: 3, POOR: 1 },
}

const pageOf = (content: InventoryCopy[]) => ({ content, page: 0, size: 25, totalElements: content.length, totalPages: 1 })

function setup(extra: Record<string, unknown> = {}) {
  tokenStore.set('staff-token')
  const list = vi.fn(() => pageOf([copy({}), copy({ id: 2, barcode: 'BC1000002', status: 'ON_LOAN', dueAt: '2026-03-16T09:00:00Z', condition: 'POOR' })]))
  const fetchMock = mockApi({
    '/api/auth/me': staffUser,
    '/api/inventory/summary': summary,
    'GET /api/copies': list,
    '/api/books/genres': [{ genre: 'Classics', count: 2 }],
    ...extra,
  })
  return { list, fetchMock }
}

describe('Manage copies', () => {
  it('counts titles and physical copies apart and lists copies with their condition', async () => {
    setup()
    renderApp(<CopiesPage />)
    expect(await screen.findByText('Titles in the catalogue')).toBeInTheDocument()
    expect(screen.getByText('Physical copies')).toBeInTheDocument()
    expect(await screen.findAllByText('Persuasion')).toHaveLength(2)
    expect(within(screen.getByRole('table')).getByText('Poor')).toBeInTheDocument()
    expect(screen.getByText(/Due /)).toBeInTheDocument()
  })

  it('sends filters to the server and keeps them in the address', async () => {
    const { list } = setup()
    renderApp(<CopiesPage />, { route: '/copies?status=DAMAGED' })
    await screen.findAllByText('Persuasion')
    const url = (list.mock.calls.at(-1) as unknown as [URL])[0]
    expect(url.searchParams.get('status')).toBe('DAMAGED')
    fireEvent.change(screen.getByRole('combobox', { name: 'Condition' }), { target: { value: 'POOR' } })
    await waitFor(() => expect((list.mock.calls.at(-1) as unknown as [URL])[0].searchParams.get('condition')).toBe('POOR'))
  })

  it('moves the selected copies to a shelf in one change', async () => {
    const bulk = vi.fn(() => ({ updated: 2 }))
    setup({ 'POST /api/copies/bulk': bulk })
    renderApp(<CopiesPage />)
    await screen.findAllByText('Persuasion')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select every copy on this page' }))
    expect(screen.getByText('2 copies selected')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Move to shelf' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'New shelf' }), { target: { value: 'B-4' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Update 2 copies' }))
    await waitFor(() => expect(bulk).toHaveBeenCalledTimes(1))
    const init = (bulk.mock.calls[0] as unknown as [URL, RequestInit])[1]
    expect(JSON.parse(String(init.body))).toEqual({ ids: [1, 2], shelfLocation: 'B-4' })
  })

  it('shows why nothing changed when a copy is on loan', async () => {
    const bulk = vi.fn(
      () =>
        new Response(JSON.stringify({ status: 409, message: 'Copy BC1000002 is on loan. Return it first, or leave it out of the selection.' }), {
          status: 409,
        }),
    )
    setup({ 'POST /api/copies/bulk': bulk })
    renderApp(<CopiesPage />)
    await screen.findAllByText('Persuasion')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select BC1000002' }))
    fireEvent.click(screen.getByRole('button', { name: 'Change status' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Update 1 copy' }))
    expect(await within(dialog).findByText(/BC1000002 is on loan/)).toBeInTheDocument()
  })

  it("opens a copy's lending history", async () => {
    setup({
      '/api/copies/1/loans': [
        {
          id: 9,
          memberId: 3,
          memberName: 'Asha Verma',
          memberCard: 'LIB-000003',
          checkedOutAt: '2026-02-01T09:00:00Z',
          dueAt: '2026-02-15T09:00:00Z',
          returnedAt: '2026-02-10T09:00:00Z',
          status: 'RETURNED',
          returnCondition: 'GOOD',
        },
      ],
    })
    renderApp(<CopiesPage />)
    await screen.findAllByText('Persuasion')
    fireEvent.click(screen.getByRole('button', { name: 'Lending history of BC1000001' }))
    expect(await screen.findByText('Asha Verma')).toBeInTheDocument()
    expect(screen.getByText('LIB-000003')).toBeInTheDocument()
  })
})
