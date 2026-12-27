import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import MemberDetailPage from './MemberDetailPage'
import MembersPage from './MembersPage'
import { tokenStore } from '../api/client'
import type { ActivityEntry, MemberEligibility, User } from '../api/types'
import { memberUser, mockApi, renderApp, staffUser } from '../test/utils'

afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const empty = { content: [], page: 0, size: 50, totalElements: 0, totalPages: 0 }
const asha: User = { ...memberUser, id: 5, fullName: 'Asha Verma' }

const eligible: MemberEligibility = {
  canBorrow: true,
  problems: [],
  activeLoans: 1,
  maxActiveLoans: 5,
  loansLeft: 4,
  overdueLoans: 0,
  outstandingFines: 0,
  fineBlockThreshold: 100,
  loanDays: 14,
  maxRenewals: 2,
}

const activity: ActivityEntry[] = [
  {
    id: 2,
    actorName: 'Lena Librarian',
    action: 'MEMBER_SUSPENDED',
    details: 'suspended Asha Verma: Card reported lost',
    createdAt: '2026-03-02T10:00:00Z',
    entityType: 'MEMBER',
    entityId: 5,
  },
]

function setup(extra: Record<string, unknown> = {}) {
  tokenStore.set('staff-token')
  return mockApi({
    '/api/auth/me': staffUser,
    '/api/users/5': asha,
    '/api/users/5/eligibility': eligible,
    '/api/users/5/activity': activity,
    '/api/loans': empty,
    '/api/holds': empty,
    '/api/fines': empty,
    ...extra,
  })
}

const renderProfile = () => renderApp(<MemberDetailPage />, { route: '/members/5', path: '/members/:id' })

describe('member profile', () => {
  it('shows whether the member can borrow and the rules behind it', async () => {
    setup()
    renderProfile()
    const panel = await screen.findByRole('region', { name: 'Borrowing' })
    expect(panel).toHaveTextContent('Can borrow')
    expect(panel).toHaveTextContent('4 of 5 loans left. Books are lent for 14 days and can be renewed 2 times.')
  })

  it("lists every reason a member can't borrow", async () => {
    setup({
      '/api/users/5/eligibility': {
        ...eligible,
        canBorrow: false,
        loansLeft: 0,
        problems: ["Asha Verma's account is suspended.", 'Asha Verma already has 5 books out, the most allowed.'],
      },
    })
    renderProfile()
    const panel = await screen.findByRole('region', { name: 'Borrowing' })
    expect(panel).toHaveTextContent("Can't borrow right now")
    expect(within(panel).getAllByRole('listitem')).toHaveLength(2)
  })

  it('suspends the account with a reason', async () => {
    const suspend = vi.fn((_url: URL, init?: RequestInit) => {
      expect(JSON.parse(String(init?.body))).toEqual({ reason: 'Card reported lost' })
      return { ...asha, status: 'SUSPENDED' }
    })
    setup({ 'POST /api/users/5/suspend': suspend })
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: /Suspend/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Suspend Asha Verma?' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Reason/ }), { target: { value: 'Card reported lost' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Suspend account' }))
    await waitFor(() => expect(suspend).toHaveBeenCalled())
    expect(await screen.findByText("Asha Verma's account is suspended")).toBeInTheDocument()
  })

  it("doesn't offer to suspend your own account", async () => {
    setup({ '/api/users/2': staffUser, '/api/users/2/eligibility': eligible, '/api/users/2/activity': [] })
    renderApp(<MemberDetailPage />, { route: '/members/2', path: '/members/:id' })
    await screen.findByRole('region', { name: 'Borrowing' })
    expect(screen.queryByRole('button', { name: /Suspend/ })).not.toBeInTheDocument()
  })

  it('shows the account activity', async () => {
    setup()
    renderProfile()
    fireEvent.click(await screen.findByRole('tab', { name: /Activity/ }))
    expect(await screen.findByText(/suspended Asha Verma: Card reported lost/)).toBeInTheDocument()
    expect(screen.getByText('Lena Librarian')).toBeInTheDocument()
  })
})

describe('member directory', () => {
  it('sends the sort and the needs-attention filter to the server', async () => {
    const list = vi.fn(() => ({ content: [asha], page: 0, size: 20, totalElements: 1, totalPages: 1 }))
    tokenStore.set('staff-token')
    mockApi({ '/api/auth/me': staffUser, 'GET /api/users': list })
    renderApp(<MembersPage />)
    await screen.findByText('Asha Verma')
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort members' }), { target: { value: 'fines' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Needs attention' }), { target: { value: 'overdue' } })
    await waitFor(() => {
      const url = (list.mock.calls.at(-1) as unknown as [URL])[0]
      expect(url.searchParams.get('sort')).toBe('fines')
      expect(url.searchParams.get('standing')).toBe('overdue')
    })
  })
})
