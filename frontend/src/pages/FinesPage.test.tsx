import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import FinesPage from './FinesPage'
import { tokenStore } from '../api/client'
import type { Fine, FinePayment, FineSummary } from '../api/types'
import { mockApi, renderApp, staffUser } from '../test/utils'
import { paymentReceiptRows } from '../components/PaymentReceipt'
import { parseAmount } from '../components/FineDialogs'

afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const fine = (over: Partial<Fine>): Fine => ({
  id: 45,
  memberId: 3,
  memberName: 'Asha Verma',
  memberCard: 'LIB-000003',
  loanId: null,
  bookTitle: 'Persuasion',
  amount: 50,
  paidAmount: 0,
  balance: 50,
  reason: 'DAMAGE',
  status: 'UNPAID',
  note: null,
  createdAt: '2026-03-20T09:00:00Z',
  resolvedAt: null,
  resolvedByName: null,
  ...over,
})

const payment = (over: Partial<FinePayment>): FinePayment => ({
  id: 123,
  fineId: 45,
  memberId: 3,
  memberName: 'Asha Verma',
  memberCard: 'LIB-000003',
  amount: 20,
  method: 'CASH',
  reference: null,
  balanceAfter: 30,
  fineAmount: 50,
  fineReason: 'DAMAGE',
  bookTitle: 'Persuasion',
  receivedByName: 'Lena Librarian',
  paidAt: '2026-03-21T10:00:00Z',
  ...over,
})

const summary: FineSummary = {
  from: '2026-02-20',
  to: '2026-03-21',
  outstanding: { count: 4, amount: 120.5 },
  partlyPaid: 1,
  outstandingOverdue: 40,
  outstandingLost: 70.5,
  outstandingOther: 10,
  charged: { count: 6, amount: 150 },
  collected: { count: 3, amount: 45.25 },
  paidInFull: 2,
  waived: { count: 1, amount: 5 },
}
const pageOf = <T,>(content: T[]) => ({ content, page: 0, size: 20, totalElements: content.length, totalPages: 1 })

function setup(extra: Record<string, unknown> = {}) {
  tokenStore.set('staff-token')
  const list = vi.fn(() => pageOf([fine({}), fine({ id: 46, memberId: 4, memberName: 'Bina Rao', amount: 12, paidAmount: 2, balance: 10, reason: 'OVERDUE' })]))
  const summaryFn = vi.fn(() => summary)
  mockApi({ '/api/auth/me': staffUser, 'GET /api/fines/summary': summaryFn, 'GET /api/fines': list, ...extra })
  return { list, summaryFn }
}

describe('fines and payments workspace', () => {
  it('shows what is owed and what was collected and waived in the chosen period', async () => {
    const { summaryFn } = setup()
    renderApp(<FinesPage />)
    const overview = await screen.findByRole('region', { name: 'Fines overview' })
    await waitFor(() => expect(overview).toHaveTextContent('4 fines, 1 part paid'))
    expect(overview).toHaveTextContent('3 payments, 2 paid in full')
    expect(overview).toHaveTextContent('1 waived')
    fireEvent.change(screen.getByRole('combobox', { name: 'Period for collected and waived' }), { target: { value: '7' } })
    await waitFor(() => {
      const url = (summaryFn.mock.calls.at(-1) as unknown as [URL])[0]
      const from = new Date(`${url.searchParams.get('from')}T00:00:00`)
      const to = new Date(`${url.searchParams.get('to')}T00:00:00`)
      expect(Math.round((to.getTime() - from.getTime()) / 86_400_000)).toBe(6)
    })
  })

  it('marks part-paid fines and sends search, reason and sort to the server', async () => {
    const { list } = setup()
    renderApp(<FinesPage />)
    expect(await screen.findByText('Part paid')).toBeInTheDocument()
    const last = () => (list.mock.calls.at(-1) as unknown as [URL])[0].searchParams
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort fines' }), { target: { value: 'largest' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Reason' }), { target: { value: 'LOST' } })
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search fines' }), { target: { value: 'bina' } })
    await waitFor(() => {
      expect(last().get('sort')).toBe('largest')
      expect(last().get('reason')).toBe('LOST')
      expect(last().get('q')).toBe('bina')
    })
  })

  it('takes a part payment once, then shows the receipt the server recorded', async () => {
    const pay = vi.fn(() => ({ fine: fine({ paidAmount: 20, balance: 30 }), payment: payment({ method: 'CARD', reference: 'Slip 9' }) }))
    setup({ 'POST /api/fines/45/pay': pay })
    renderApp(<FinesPage />)
    const row = (await screen.findAllByRole('row')).find((r) => within(r).queryByText('Asha Verma'))!
    fireEvent.click(within(row).getByRole('button', { name: 'Take payment' }))
    const dialog = await screen.findByRole('dialog')
    const amount = within(dialog).getByLabelText('Amount received')
    expect(amount).toHaveValue('50.00')

    fireEvent.change(amount, { target: { value: '60' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }))
    expect(await within(dialog).findByText('Only ₹50.00 is owed')).toBeInTheDocument()
    expect(pay).not.toHaveBeenCalled()

    fireEvent.change(amount, { target: { value: '20' } })
    fireEvent.change(within(dialog).getByLabelText('Paid by'), { target: { value: 'CARD' } })
    fireEvent.change(within(dialog).getByLabelText('Payment reference (optional)'), { target: { value: 'Slip 9' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }))
    const receipt = await within(dialog).findByTestId('payment-receipt')
    expect(pay).toHaveBeenCalledTimes(1)
    const sent = JSON.parse(((pay.mock.calls[0] as unknown as [URL, RequestInit])[1].body as string) ?? '{}')
    expect(sent).toMatchObject({ amount: 20, method: 'CARD', reference: 'Slip 9' })
    expect(sent.requestKey).toBeTruthy()
    expect(receipt).toHaveTextContent('RCPT-000123')
    expect(receipt).toHaveTextContent('LIB-000003')
    expect(receipt).not.toHaveTextContent('Asha Verma')
    expect(receipt).toHaveTextContent('Still owed₹30.00')
  })

  it('keeps the page up when a part payment dialog is closed, and clears a fixed amount error', async () => {
    setup()
    renderApp(<FinesPage />)
    const row = (await screen.findAllByRole('row')).find((r) => within(r).queryByText('Asha Verma'))!
    fireEvent.click(within(row).getByRole('button', { name: 'Take payment' }))
    const dialog = await screen.findByRole('dialog')
    const amount = within(dialog).getByLabelText('Amount received')
    fireEvent.change(amount, { target: { value: '60' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }))
    expect(await within(dialog).findByText('Only ₹50.00 is owed')).toBeInTheDocument()
    fireEvent.change(amount, { target: { value: '20' } })
    expect(within(dialog).queryByText('Only ₹50.00 is owed')).not.toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('heading', { name: 'Fines and payments' })).toBeInTheDocument()
    expect(screen.getByText('Asha Verma')).toBeInTheDocument()
  })

  it('lists payments with their receipts', async () => {
    setup({ 'GET /api/payments': pageOf([payment({})]) })
    renderApp(<FinesPage />, { route: '/fines?status=PAYMENTS' })
    expect(await screen.findByText('RCPT-000123')).toBeInTheDocument()
    expect(screen.getByText('₹30.00 left')).toBeInTheDocument()
  })
})

describe('payment amounts and receipts', () => {
  it('reads amounts in hundredths and refuses anything else', () => {
    expect(parseAmount('12.5')).toBe(1250)
    expect(parseAmount('0.10')).toBe(10)
    expect(parseAmount(' 7 ')).toBe(700)
    expect(parseAmount('1.005')).toBeNull()
    expect(parseAmount('-3')).toBeNull()
    expect(parseAmount('1e3')).toBeNull()
  })

  it('prints the card number, never the name, and says what is left', () => {
    const rows = paymentReceiptRows(payment({ reference: 'TXN 77' }), (n) => n.toFixed(2))
    const text = rows.map(([k, v]) => `${k}: ${v}`).join('\n')
    expect(text).toContain('Receipt no.: RCPT-000123')
    expect(text).toContain('For charge: FN-000045 · Damage')
    expect(text).toContain('Payment reference: TXN 77')
    expect(text).toContain('Still owed: 30.00')
    expect(text).toContain('Received by: Lena Librarian')
    expect(text).not.toContain('Asha')
  })
})
