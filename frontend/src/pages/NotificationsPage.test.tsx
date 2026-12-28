import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import NotificationsPage from './NotificationsPage'
import { tokenStore } from '../api/client'
import type { AppNotification, User } from '../api/types'
import { memberUser, mockApi, renderApp, staffUser } from '../test/utils'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  tokenStore.clear()
})

const adminUser: User = { ...staffUser, id: 1, role: 'ADMIN', fullName: 'Ada Admin', email: 'admin@library.local' }

const note = (over: Partial<AppNotification>): AppNotification => ({
  id: 1,
  type: 'STAFF_DAMAGED',
  title: 'Damaged on return: Dune',
  message: 'Copy BC1 came back damaged.',
  link: '/copies?status=DAMAGED&q=BC1',
  read: false,
  createdAt: '2026-03-02T09:00:00Z',
  ...over,
})
const pageOf = (content: AppNotification[]) => ({ content, page: 0, size: 20, totalElements: content.length, totalPages: 1 })

function setup(user: User = staffUser) {
  tokenStore.set('token')
  const history = vi.fn(() => pageOf([note({}), note({ id: 2, type: 'HOLD_READY', title: 'Ready to collect: Emma', read: true, link: null })]))
  const readAll = vi.fn(() => new Response(null, { status: 204 }))
  const read = vi.fn(() => new Response(null, { status: 204 }))
  const announce = vi.fn(() => new Response(JSON.stringify({ sent: 3 }), { status: 201, headers: { 'Content-Type': 'application/json' } }))
  mockApi({
    '/api/auth/me': user,
    'GET /api/notifications/history': history,
    'GET /api/notifications/counts': { unread: 3, byType: { STAFF_DAMAGED: 1, STAFF_PAYMENT: 2 } },
    'POST /api/notifications/read-all': readAll,
    'POST /api/notifications/1/read': read,
    'POST /api/staff/announcements': announce,
  })
  return { history, readAll, read, announce }
}

const lastQuery = (fn: ReturnType<typeof vi.fn>) => (fn.mock.calls.at(-1) as unknown as [URL])[0].searchParams

describe('notification centre', () => {
  it('lists staff alert kinds with unread counts and filters by kind and unread', async () => {
    const { history } = setup()
    renderApp(<NotificationsPage />)
    const kinds = await screen.findByRole('navigation', { name: 'Notification kinds' })
    await waitFor(() => expect(within(kinds).getByRole('button', { name: /Payments/ })).toHaveTextContent('2'))
    expect(within(kinds).getByRole('button', { name: /Damaged copies/ })).toHaveTextContent('1')
    expect(await screen.findByText('Damaged on return: Dune')).toBeInTheDocument()

    fireEvent.click(within(kinds).getByRole('button', { name: /Payments/ }))
    await waitFor(() => expect(lastQuery(history).get('category')).toBe('STAFF_PAYMENT'))
    fireEvent.click(screen.getByLabelText('Unread only'))
    await waitFor(() => expect(lastQuery(history).get('unread')).toBe('true'))
  })

  it('marks one kind read, and marks an alert read when it is opened', async () => {
    const { readAll, read } = setup()
    renderApp(<NotificationsPage />, { route: '/notifications?category=STAFF_PAYMENT' })
    fireEvent.click(await screen.findByRole('button', { name: 'Mark payments read' }))
    await waitFor(() => expect((readAll.mock.calls[0] as unknown as [URL])[0].searchParams.get('category')).toBe('STAFF_PAYMENT'))
    fireEvent.click(await screen.findByText('Damaged on return: Dune'))
    await waitFor(() => expect(read).toHaveBeenCalled())
  })

  it('shows members only their own notifications, without staff kinds or messaging', async () => {
    setup(memberUser)
    renderApp(<NotificationsPage />)
    expect(await screen.findByText('Ready to collect: Emma')).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Notification kinds' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Message staff/ })).not.toBeInTheDocument()
  })

  it('lets an admin message every staff member', async () => {
    const { announce } = setup(adminUser)
    renderApp(<NotificationsPage />)
    fireEvent.click(await screen.findByRole('button', { name: /Message staff/ }))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Stocktake' } })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Friday at 4' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(announce).toHaveBeenCalled())
    expect(await screen.findByText('Sent to 3 staff members')).toBeInTheDocument()
  })
})
