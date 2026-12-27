import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { PrintReceiptButton, ReceiptBody, receiptKindFor, receiptRows, receiptTitle, txRef } from './Receipt'
import type { Fine, Loan, LoanRenewal } from '../api/types'
import { mockApi, renderApp } from '../test/utils'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.classList.remove('printing-receipt')
})

const loan: Loan = {
  id: 123,
  bookId: 7,
  bookTitle: 'Persuasion',
  bookAuthors: 'Jane Austen',
  coverUrl: null,
  copyId: 9,
  barcode: 'BC-7-1',
  memberId: 3,
  memberName: 'Asha Verma',
  memberCard: 'LIB-000003',
  checkedOutAt: '2026-03-02T09:00:00Z',
  dueAt: '2026-03-16T09:00:00Z',
  returnedAt: null,
  renewals: 0,
  maxRenewals: 2,
  status: 'ACTIVE',
  overdue: false,
  daysOverdue: 0,
  accruedFine: 0,
  canRenew: true,
  renewBlockedReason: null,
  issuedByName: 'Lena Librarian',
  returnedByName: null,
  returnCondition: null,
}

const renewal: LoanRenewal = {
  renewedAt: '2026-03-15T10:00:00Z',
  renewedByName: null,
  byMember: true,
  oldDueAt: '2026-03-16T09:00:00Z',
  newDueAt: '2026-03-30T09:00:00Z',
}

const fine = (over: Partial<Fine>): Fine => ({
  id: 1,
  memberId: 3,
  memberName: 'Asha Verma',
  memberCard: 'LIB-100200',
  loanId: 123,
  bookTitle: 'Persuasion',
  amount: 50,
  paidAmount: 0,
  balance: 50,
  resolvedByName: null,
  reason: 'DAMAGE',
  status: 'UNPAID',
  note: 'Coffee stain on pages 4 to 9, member called on 98765 43210',
  createdAt: '2026-03-20T09:00:00Z',
  resolvedAt: null,
  ...over,
})

const money = (n: number) => `INR ${n}`
const settings = () => mockApi({ '/api/settings': { libraryName: 'Riverside Library', currency: 'INR' } })

describe('receipts', () => {
  it('formats the reference the search accepts', () => {
    expect(txRef(123)).toBe('TX-000123')
  })

  it('has everything the desk needs on a loan receipt and nothing private', async () => {
    settings()
    renderApp(<ReceiptBody loan={loan} kind="ISSUE" printedAt="2026-03-02T09:05:00Z" />)
    const receipt = screen.getByTestId('receipt')
    expect(await within(receipt).findByText('Riverside Library')).toBeInTheDocument()
    for (const text of ['Loan receipt', 'TX-000123', 'LIB-000003', 'Persuasion', 'Jane Austen', 'BC-7-1', 'Lena Librarian'])
      expect(within(receipt).getAllByText(text).length).toBeGreaterThan(0)
    expect(within(receipt).getByText('Issued')).toBeInTheDocument()
    expect(within(receipt).getByText('Due back')).toBeInTheDocument()
    expect(within(receipt).getByRole('img', { name: 'Barcode for TX-000123' })).toBeInTheDocument()
    expect(within(receipt).getByText(/^Printed /)).toBeInTheDocument()
    expect(receipt.textContent).not.toContain('Asha')
    expect(receipt.textContent).not.toContain('@')
  })

  it('shows the latest renewal on a renewal receipt', () => {
    const renewed = { ...loan, renewals: 1, dueAt: renewal.newDueAt }
    expect(receiptKindFor(renewed, [renewal])).toBe('RENEWAL')
    expect(receiptTitle(renewed, 'RENEWAL')).toBe('Renewal receipt')
    const rows = Object.fromEntries(receiptRows(renewed, 'RENEWAL', [], [renewal], money))
    expect(rows['Renewed by']).toBe('Member, online')
    expect(rows['Renewals']).toBe('1 of 2')
    expect(rows['Was due']).toBeDefined()
    expect(rows['Due back']).toBeDefined()
  })

  it('names a lost item as lost and says who recorded it', () => {
    const lost = { ...loan, status: 'LOST' as const, returnedAt: '2026-03-20T09:00:00Z', returnedByName: 'Lena Librarian', returnCondition: 'LOST' as const }
    expect(receiptKindFor(lost)).toBe('RETURN')
    expect(receiptTitle(lost, 'RETURN')).toBe('Lost item receipt')
    const rows = Object.fromEntries(receiptRows(lost, 'RETURN', [fine({ reason: 'LOST', amount: 400 })], [], money))
    expect(rows['Marked lost']).toBeDefined()
    expect(rows['Recorded by']).toBe('Lena Librarian')
    expect(rows['Condition']).toBeUndefined()
    expect(rows['Replacement fee']).toBe('INR 400')
  })

  it('says whether each charge on a return is paid or waived, and leaves out staff notes', () => {
    const returned = {
      ...loan,
      status: 'RETURNED' as const,
      returnedAt: '2026-03-20T09:00:00Z',
      returnedByName: 'Lena Librarian',
      returnCondition: 'DAMAGED' as const,
    }
    const charges = [fine({}), fine({ id: 2, reason: 'OVERDUE', amount: 10, status: 'WAIVED' })]
    const rows = receiptRows(returned, 'RETURN', charges, [], money)
    expect(rows).toContainEqual(['Damage charge', 'INR 50'])
    expect(rows).toContainEqual(['Late fee', 'INR 10 (waived)'])
    expect(rows).toContainEqual(['Condition', 'Damaged'])
    expect(rows).toContainEqual(['Checked in by', 'Lena Librarian'])
    expect(JSON.stringify(rows)).not.toMatch(/Coffee|98765|Asha/)
  })

  it('opens the receipt to check, and prints only from the Print button', async () => {
    settings()
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    renderApp(<PrintReceiptButton loan={loan} kind="ISSUE" />)
    fireEvent.click(screen.getByRole('button', { name: /Receipt/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/not the member's name or contact details/)).toBeInTheDocument()
    expect(within(dialog).getByTestId('receipt')).toBeInTheDocument()
    expect(print).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: /^Print$/ }))
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
    expect(document.getElementById('receipt-print')).not.toBeNull()
    expect(document.body.classList.contains('printing-receipt')).toBe(true)
  })
})
