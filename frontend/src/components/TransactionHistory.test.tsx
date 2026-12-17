import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { useLocation } from 'react-router-dom'
import { TransactionHistory } from './TransactionHistory'
import { tokenStore } from '../api/client'
import type { Loan } from '../api/types'
import { mockApi, renderApp, staffUser } from '../test/utils'

afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const loan = {
  id: 76,
  bookId: 7,
  bookTitle: 'Persuasion',
  bookAuthors: 'Jane Austen',
  barcode: 'BC-7-1',
  memberId: 21,
  memberName: 'Asha Verma',
  memberCard: 'LIB-000021',
  checkedOutAt: '2026-03-02T09:00:00Z',
  dueAt: '2026-03-16T09:00:00Z',
  returnedAt: '2026-03-10T09:00:00Z',
  renewals: 0,
  maxRenewals: 2,
  status: 'RETURNED',
  overdue: false,
  accruedFine: 0,
  canRenew: false,
  renewBlockedReason: null,
  issuedByName: 'Lena Librarian',
  returnedByName: 'Ravi Desk',
  returnCondition: 'DAMAGED',
} as unknown as Loan

const pageOf = (content: Loan[], size = 20) => ({ content, page: 0, size, totalElements: content.length, totalPages: content.length ? 1 : 0 })

function Address() {
  const l = useLocation()
  return <p data-testid="address">{l.search}</p>
}

function setup(route: string, list: (url: URL) => unknown) {
  tokenStore.set('t')
  const fetchMock = mockApi({
    '/api/auth/me': staffUser,
    '/api/settings': { libraryName: 'Shelfwise', currency: 'INR' },
    '/api/loans': list,
    '/api/loans/librarians': [{ id: 2, fullName: 'Lena Librarian' }, { id: 9, fullName: 'Ravi Desk' }],
    '/api/users/21': { ...staffUser, id: 21, role: 'MEMBER', fullName: 'Asha Verma' },
  })
  renderApp(
    <>
      <TransactionHistory />
      <Address />
    </>,
    { route },
  )
  return fetchMock
}

describe('TransactionHistory', () => {
  it('reads filters from the address, sends them to the server and keeps changes in the address', async () => {
    const seen: URL[] = []
    setup('/circulation?tab=ALL&member=21&librarian=9', (url) => {
      seen.push(url)
      return pageOf([loan])
    })
    expect((await screen.findAllByText('Persuasion')).length).toBeGreaterThan(0)
    expect(seen[0].searchParams.get('status')).toBe('ALL')
    expect(seen[0].searchParams.get('memberId')).toBe('21')
    expect(seen[0].searchParams.get('librarianId')).toBe('9')
    expect(await screen.findByText('Member: Asha Verma')).toBeInTheDocument()
    // The filter panel opens by itself when filters are on, with the librarian chosen.
    expect(await screen.findByRole('option', { name: 'Ravi Desk' })).toBeInTheDocument()
    expect(screen.getByLabelText(/Librarian/)).toHaveValue('9')

    fireEvent.change(screen.getByLabelText('Came back as'), { target: { value: 'DAMAGED' } })
    fireEvent.change(screen.getByLabelText('Dates to filter by'), { target: { value: 'returned' } })
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-03-01' } })
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-03-31' } })
    await waitFor(() => expect(seen.at(-1)!.searchParams.get('to')).toBe(new Date(2026, 3, 1).toISOString()))
    const last = seen.at(-1)!.searchParams
    expect(last.get('condition')).toBe('DAMAGED')
    expect(last.get('dates')).toBe('returned')
    expect(last.get('from')).toBe(new Date(2026, 2, 1).toISOString())
    expect(screen.getByTestId('address')).toHaveTextContent('condition=DAMAGED')
    expect(screen.getByTestId('address')).toHaveTextContent('from=2026-03-01')

    fireEvent.change(screen.getByLabelText('Rows per page'), { target: { value: '50' } })
    await waitFor(() => expect(seen.at(-1)!.searchParams.get('size')).toBe('50'))

    fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Member: Asha Verma' }))
    await waitFor(() => expect(seen.at(-1)!.searchParams.get('memberId')).toBeNull())
  })

  it('offers to clear filters when nothing matches, and warns about a backwards date range', async () => {
    const seen: URL[] = []
    setup('/circulation?tab=ALL&condition=LOST', (url) => {
      seen.push(url)
      return pageOf(url.searchParams.get('condition') ? [] : [loan])
    })
    expect(await screen.findByText('No transactions match these filters')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-04-01' } })
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-03-01' } })
    expect(await screen.findByText('The start date must be on or before the end date.')).toBeInTheDocument()
    expect(seen.some((u) => u.searchParams.get('to') !== null && u.searchParams.get('from') !== null)).toBe(false)

    const buttons = screen.getAllByRole('button', { name: 'Clear filters' })
    expect(buttons).toHaveLength(2)
    fireEvent.click(buttons[1])
    expect((await screen.findAllByText('Persuasion')).length).toBeGreaterThan(0)
    expect(screen.getByTestId('address').textContent).toBe('?tab=ALL')
  })
})
