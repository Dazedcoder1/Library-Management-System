import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import HoldsPage from './HoldsPage'
import { tokenStore } from '../api/client'
import type { Hold, HoldSummary } from '../api/types'
import { mockApi, renderApp, staffUser } from '../test/utils'

afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const hold = (over: Partial<Hold>): Hold => ({
  id: 1,
  bookId: 7,
  bookTitle: 'Emma',
  bookAuthors: 'Jane Austen',
  coverUrl: null,
  memberId: 3,
  memberName: 'Asha Verma',
  memberCard: 'LIB-000003',
  status: 'WAITING',
  placedAt: '2026-03-01T10:00:00Z',
  readyAt: null,
  expiresAt: null,
  position: 1,
  copyBarcode: null,
  ...over,
})

const summary: HoldSummary = {
  waiting: 4,
  ready: 2,
  active: 6,
  expiringWithinDay: 1,
  expired: 3,
  cancelled: 2,
  fulfilled: 9,
  averageWaitDays: 2.5,
  waitSample: 11,
}
const pageOf = (content: Hold[]) => ({ content, page: 0, size: 20, totalElements: content.length, totalPages: 1 })

function setup(extra: Record<string, unknown> = {}) {
  tokenStore.set('staff-token')
  const list = vi.fn(() => pageOf([hold({}), hold({ id: 2, memberId: 4, memberName: 'Bina Rao', memberCard: 'LIB-000004', position: 2 })]))
  mockApi({ '/api/auth/me': staffUser, '/api/holds/summary': summary, 'GET /api/holds': list, ...extra })
  return list
}

describe('reservations workspace', () => {
  it('shows the counts and the average wait', async () => {
    setup()
    renderApp(<HoldsPage />)
    const overview = await screen.findByRole('region', { name: 'Reservations overview' })
    await waitFor(() => expect(overview).toHaveTextContent('Active reservations6'))
    expect(overview).toHaveTextContent('1 must be collected within a day')
    expect(overview).toHaveTextContent('2.5 days')
    expect(overview).toHaveTextContent('3 expired, 2 cancelled, 9 collected')
  })

  it('sends the tab, search and sort to the server', async () => {
    const list = setup()
    renderApp(<HoldsPage />, { route: '/holds?status=WAITING' })
    await screen.findAllByText('Emma')
    const last = () => (list.mock.calls.at(-1) as unknown as [URL])[0].searchParams
    expect(last().get('status')).toBe('WAITING')
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort reservations' }), { target: { value: 'expiring' } })
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search reservations' }), { target: { value: 'bina' } })
    await waitFor(() => {
      expect(last().get('sort')).toBe('expiring')
      expect(last().get('q')).toBe('bina')
    })
  })

  it('offers Shelve only to the first person in line', async () => {
    const ready = vi.fn(() => hold({ status: 'READY' }))
    setup({ 'POST /api/holds/1/ready': ready })
    renderApp(<HoldsPage />, { route: '/holds?status=WAITING' })
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(within(rows[1]).queryByRole('button', { name: /Shelve/ })).not.toBeInTheDocument()
    fireEvent.click(within(rows[0]).getByRole('button', { name: /Shelve/ }))
    await waitFor(() => expect(ready).toHaveBeenCalled())
    expect(await screen.findByText(/is on the hold shelf for Asha Verma/)).toBeInTheDocument()
  })

  it('cancels a hold with a reason for the member', async () => {
    const cancel = vi.fn((_url: URL, init?: RequestInit) => {
      expect(JSON.parse(String(init?.body))).toEqual({ reason: 'Duplicate request' })
      return hold({ status: 'CANCELLED' })
    })
    setup({ 'POST /api/holds/1/cancel': cancel })
    renderApp(<HoldsPage />, { route: '/holds?status=WAITING' })
    const rows = (await screen.findAllByRole('row')).slice(1)
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Cancel' }))
    const dialog = await screen.findByRole('dialog', { name: 'Cancel this hold?' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Reason/ }), { target: { value: 'Duplicate request' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel hold' }))
    await waitFor(() => expect(cancel).toHaveBeenCalled())
    expect(await screen.findByText(/Cancelled Asha Verma's hold/)).toBeInTheDocument()
  })
})
