import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { RenewDialog } from './RenewDialog'
import { tokenStore } from '../api/client'
import type { Loan, RenewalPreview } from '../api/types'
import { memberUser, mockApi, renderApp } from '../test/utils'

afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const loan = {
  id: 41,
  bookId: 7,
  bookTitle: 'Persuasion',
  barcode: 'BC-7-1',
  dueAt: '2026-03-16T09:00:00Z',
  renewals: 0,
  maxRenewals: 2,
  status: 'ACTIVE',
  canRenew: true,
  renewBlockedReason: null,
} as Loan

const preview = (over: Partial<RenewalPreview>): RenewalPreview => ({
  loan,
  eligible: true,
  problems: [],
  newDueAt: '2026-03-30T09:00:00Z',
  renewalDays: 14,
  renewalsLeft: 2,
  waitingHolds: 0,
  ...over,
})

describe('RenewDialog', () => {
  it('shows the new due date and renews only on confirm', async () => {
    tokenStore.set('member-token')
    const renewed = vi.fn(() => ({ ...loan, dueAt: '2026-03-30T09:00:00Z', renewals: 1 }))
    const onClose = vi.fn()
    mockApi({ '/api/auth/me': memberUser, 'GET /api/loans/41/renewal': preview({}), 'POST /api/loans/41/renew': renewed })
    renderApp(<RenewDialog loan={loan} onClose={onClose} />)

    const confirm = await screen.findByRole('button', { name: /^Renew to / })
    expect(screen.getByText('0 of 2')).toBeInTheDocument()
    expect(screen.getByText('14 days')).toBeInTheDocument()
    expect(renewed).not.toHaveBeenCalled()
    fireEvent.click(confirm)
    await waitFor(() => expect(renewed).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('lists every reason and offers no renew button when it cannot be renewed', async () => {
    tokenStore.set('member-token')
    const problems = ["Someone is waiting for this book, so it can't be renewed.", 'Asha Verma has 12.00 USD in unpaid fines. Fines need to be paid before borrowing.']
    mockApi({ '/api/auth/me': memberUser, 'GET /api/loans/41/renewal': preview({ eligible: false, problems, waitingHolds: 1 }) })
    renderApp(<RenewDialog loan={loan} onClose={() => {}} />)

    expect(await screen.findByText(problems[0])).toBeInTheDocument()
    expect(screen.getByText(problems[1])).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Renew to / })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
  })
})
