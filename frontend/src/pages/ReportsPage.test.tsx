import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import ReportsPage from './ReportsPage'
import { tokenStore } from '../api/client'
import type { Report } from '../api/types'
import { mockApi, renderApp, staffUser } from '../test/utils'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  tokenStore.clear()
})

const report = (over: Partial<Report> = {}): Report => ({
  kind: 'circulation',
  title: 'Circulation',
  from: '2026-03-01',
  to: '2026-03-30',
  group: 'day',
  currency: 'INR',
  generatedAt: '2026-03-30T10:00:00Z',
  figures: [
    { label: 'Checkouts', value: 42, kind: 'number', hint: null },
    { label: 'Returns', value: 30, kind: 'number', hint: '4 came back late' },
  ],
  tables: [
    {
      key: 'activity',
      title: 'Circulation by day',
      note: null,
      columns: [
        { key: 'period', label: 'Day', kind: 'date' },
        { key: 'checkouts', label: 'Checkouts', kind: 'number' },
      ],
      rows: [
        { period: '2026-03-01', checkouts: 3 },
        { period: '2026-03-02', checkouts: 5 },
      ],
    },
    {
      key: 'mostBorrowed',
      title: 'Most borrowed books',
      note: 'The 20 titles taken out most in this period.',
      columns: [
        { key: 'title', label: 'Book', kind: 'text' },
        { key: 'checkouts', label: 'Checkouts', kind: 'number' },
      ],
      rows: [{ title: 'Dune', checkouts: 7 }],
    },
  ],
  ...over,
})

const money: Report = report({
  kind: 'financial',
  title: 'Fines and payments',
  figures: [{ label: 'Collected', value: 1250.5, kind: 'money', hint: '3 payments' }],
  tables: [
    {
      key: 'collection',
      title: 'Charged, collected and waived by day',
      note: null,
      columns: [
        { key: 'period', label: 'Day', kind: 'date' },
        { key: 'collected', label: 'Collected', kind: 'money' },
      ],
      rows: [{ period: '2026-03-02', collected: 20 }],
    },
  ],
})

function setup() {
  tokenStore.set('staff-token')
  const circ = vi.fn(() => report())
  const fin = vi.fn((url: URL) =>
    url.searchParams.get('format') === 'csv' ? new Response('Day,Collected\r\n', { headers: { 'Content-Type': 'text/csv' } }) : money,
  )
  const fetchFn = mockApi({ '/api/auth/me': staffUser, 'GET /api/reports/circulation': circ, 'GET /api/reports/financial': fin })
  return { circ, fin, fetchFn }
}

describe('reports workspace', () => {
  it('shows the figures and every table of the chosen report', async () => {
    const { circ } = setup()
    renderApp(<ReportsPage />)
    const figures = await screen.findByRole('region', { name: 'Report figures' })
    await waitFor(() => expect(figures).toHaveTextContent('Checkouts42'))
    expect(figures).toHaveTextContent('4 came back late')
    const activity = screen.getByRole('region', { name: 'Circulation by day' })
    expect(within(activity).getAllByRole('row')).toHaveLength(3)
    expect(screen.getByRole('region', { name: 'Most borrowed books' })).toHaveTextContent('Dune')
    const url = (circ.mock.calls[0] as unknown as [URL])[0]
    const from = new Date(`${url.searchParams.get('from')}T00:00:00`)
    const to = new Date(`${url.searchParams.get('to')}T00:00:00`)
    expect(Math.round((to.getTime() - from.getTime()) / 86_400_000)).toBe(29)
  })

  it('switches report, dates and grouping, and shows money as money', async () => {
    const { fin } = setup()
    renderApp(<ReportsPage />)
    await screen.findByRole('region', { name: 'Report figures' })
    fireEvent.click(screen.getByRole('tab', { name: 'Money' }))
    expect(await screen.findByText('₹1,250.50')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Rows'), { target: { value: 'week' } })
    fireEvent.change(screen.getByLabelText('Dates'), { target: { value: '7' } })
    await waitFor(() => {
      const last = (fin.mock.calls.at(-1) as unknown as [URL])[0].searchParams
      expect(last.get('group')).toBe('week')
      const days = (new Date(`${last.get('to')}T00:00:00`).getTime() - new Date(`${last.get('from')}T00:00:00`).getTime()) / 86_400_000
      expect(Math.round(days)).toBe(6)
    })
  })

  it('refuses a custom range that ends before it starts, without asking the server', async () => {
    const { circ } = setup()
    renderApp(<ReportsPage />, { route: '/reports?period=custom&from=2026-03-10&to=2026-03-01' })
    expect(await screen.findByText('The start date must be on or before the end date.')).toBeInTheDocument()
    expect(circ).not.toHaveBeenCalled()
  })

  it('downloads one table as CSV with the same dates', async () => {
    const { fin } = setup()
    const createUrl = vi.fn(() => 'blob:report')
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    renderApp(<ReportsPage />, { route: '/reports?report=financial' })
    fireEvent.click(await screen.findByRole('button', { name: 'Download Charged, collected and waived by day as CSV' }))
    await waitFor(() => expect(click).toHaveBeenCalled())
    const csvCall = fin.mock.calls.map((c) => (c as unknown as [URL])[0]).find((u) => u.searchParams.get('format') === 'csv')!
    expect(csvCall.searchParams.get('table')).toBe('collection')
    expect(csvCall.searchParams.get('from')).toBeTruthy()
  })

  it('prints the whole report on its own', async () => {
    setup()
    const printSpy = vi.fn()
    vi.stubGlobal('print', printSpy)
    renderApp(<ReportsPage />)
    await screen.findByRole('region', { name: 'Report figures' })
    fireEvent.click(screen.getByRole('button', { name: 'Print report' }))
    const printed = await screen.findByTestId('printed-report')
    expect(printed).toHaveTextContent('Circulation report')
    expect(printed).toHaveTextContent('Most borrowed books')
    await waitFor(() => expect(printSpy).toHaveBeenCalled())
  })
})
