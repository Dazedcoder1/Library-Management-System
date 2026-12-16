import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient } from '@tanstack/react-query'
import { App } from './App'
import { AppProviders } from './AppProviders'
import { tokenStore } from './api/client'
import type { BookDetail, Dashboard, DashboardAnalytics } from './api/types'
import { memberUser, mockApi, staffUser } from './test/utils'

beforeAll(() => {
  // recharts' ResponsiveContainer needs ResizeObserver, which jsdom lacks.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

afterEach(() => vi.unstubAllGlobals())

function renderAt(route: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter initialEntries={[route]}>
      <AppProviders client={client}>
        <App />
      </AppProviders>
    </MemoryRouter>,
  )
}

const settings = {
  libraryName: 'City Library',
  currency: 'INR',
  loanDays: 14,
  renewalDays: 14,
  maxRenewals: 2,
  maxActiveLoans: 5,
  finePerDay: 5,
  maxFinePerLoan: 200,
  lostItemFee: 500,
  holdPickupDays: 3,
  fineBlockThreshold: 100,
}

const dashboard: Dashboard = {
  totals: {
    titles: 42,
    copies: 90,
    availableCopies: 70,
    members: 12,
    activeLoans: 18,
    titlesOnLoan: 15,
    overdueLoans: 3,
    dueToday: 2,
    holdsWaiting: 4,
    holdsReady: 1,
    outstandingFines: 150,
  },
  loansByDay: [
    { date: '2026-12-13', checkouts: 3, returns: 1 },
    { date: '2026-12-14', checkouts: 5, returns: 2 },
  ],
  popularBooks: [{ bookId: 7, title: 'Atomic Habits', authors: 'James Clear', coverUrl: null, loans: 9 }],
  genreBreakdown: [{ genre: 'Fiction', count: 20 }],
  recentActivity: [{ id: 1, actorName: 'Lena Librarian', action: 'CHECKOUT', details: 'checked out Dune to Asha Verma', createdAt: '2026-12-14T10:00:00Z', entityType: 'BOOK', entityId: 3 }],
}

const analytics: DashboardAnalytics = {
  from: '2026-11-15',
  to: '2026-12-14',
  genre: null,
  summary: { checkouts: 8, returns: 3, holdsPlaced: 2, newMembers: 1 },
  days: [
    { date: '2026-12-13', checkouts: 3, returns: 1, overdue: 1, holdsPlaced: 0 },
    { date: '2026-12-14', checkouts: 5, returns: 2, overdue: 2, holdsPlaced: 2 },
  ],
  months: [{ month: '2026-12', checkouts: 8, returns: 3 }],
  popularBooks: [{ bookId: 7, title: 'Atomic Habits', authors: 'James Clear', coverUrl: null, loans: 9 }],
  activeMembers: [{ memberId: 21, name: 'Asha Verma', loans: 4 }],
  genres: [{ genre: 'Fiction', titles: 20, checkouts: 6 }],
  inventory: [
    { status: 'AVAILABLE', count: 70 },
    { status: 'ON_LOAN', count: 18 },
    { status: 'ON_HOLD_SHELF', count: 1 },
    { status: 'DAMAGED', count: 1 },
    { status: 'LOST', count: 0 },
    { status: 'WITHDRAWN', count: 0 },
  ],
  holdDemand: [{ bookId: 3, title: 'Dune', authors: 'Frank Herbert', coverUrl: null, waiting: 2, availableCopies: 0 }],
}

describe('App', () => {
  it('shows the staff dashboard with stats, charts data and activity', async () => {
    tokenStore.set('t')
    const fetchMock = mockApi({
      '/api/auth/me': staffUser,
      '/api/settings': settings,
      '/api/dashboard': dashboard,
      '/api/dashboard/analytics': analytics,
      '/api/dashboard/activity': (url: URL) => (url.searchParams.get('category') === 'fines' ? [] : dashboard.recentActivity),
      '/api/books/genres': [{ genre: 'Fiction', count: 20 }],
      '/api/notifications/unread-count': { count: 2 },
    })
    renderAt('/')
    // Figures from the database, each with what it counts.
    expect(await screen.findByText('Titles with at least one copy out')).toBeInTheDocument()
    expect(screen.getByText('42')).toBeInTheDocument()
    expect(screen.getByText('15')).toBeInTheDocument()
    expect(screen.getByText('₹150.00')).toBeInTheDocument()
    expect(screen.getByText('Copies you hold, not counting lost or withdrawn')).toBeInTheDocument()
    // Quick actions open real pages.
    expect(screen.getByRole('link', { name: 'Issue a book' })).toHaveAttribute('href', '/circulation?focus=checkout')
    expect(screen.getByRole('link', { name: 'Return a book' })).toHaveAttribute('href', '/circulation?focus=return')
    expect(screen.getByRole('link', { name: 'Register a book' })).toHaveAttribute('href', '/books/new')
    expect(screen.getByRole('link', { name: 'Find a member' })).toHaveAttribute('href', '/members?focus=search')
    expect(screen.getByRole('link', { name: 'View overdue loans' })).toHaveAttribute('href', '/circulation?tab=OVERDUE')
    expect(screen.getByRole('link', { name: 'Manage reservations' })).toHaveAttribute('href', '/holds')
    expect(screen.getByRole('button', { name: 'Add a physical copy' })).toBeInTheDocument()
    // Charts read the analytics, with a table for screen readers.
    expect(await screen.findByRole('link', { name: /Atomic Habits/ })).toHaveAttribute('href', '/books/7')
    expect(screen.getByRole('link', { name: /Asha Verma\s*4 loans/ })).toHaveAttribute('href', '/members/21')
    expect(screen.getByRole('table', { name: 'Daily checkouts and returns' })).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Inventory availability' })).toHaveTextContent('On the shelf70')
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/api/dashboard/analytics?from='))).toBe(true)
    // The activity feed links to what it's about.
    expect(await screen.findByRole('link', { name: 'checked out Dune to Asha Verma' })).toHaveAttribute('href', '/books/3')
    fireEvent.click(screen.getByRole('tab', { name: 'Fines' }))
    expect(await screen.findByText('Nothing here yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Notifications, 2 unread' })).toBeInTheDocument()
  })

  it('asks for a valid custom range before loading the charts', async () => {
    tokenStore.set('t')
    const fetchMock = mockApi({
      '/api/auth/me': staffUser,
      '/api/settings': settings,
      '/api/dashboard': dashboard,
      '/api/dashboard/analytics': analytics,
      '/api/dashboard/activity': [],
      '/api/books/genres': [],
      '/api/notifications/unread-count': { count: 0 },
    })
    renderAt('/dashboard')
    await screen.findByRole('table', { name: 'Monthly circulation' })
    fireEvent.click(screen.getByRole('tab', { name: 'Custom' }))
    const from = await screen.findByLabelText('From')
    fireEvent.change(from, { target: { value: '2030-01-01' } })
    expect(await screen.findByText('The start date must be on or before the end date.')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('from=2030-01-01'))).toBe(false)
  })

  it('sends members from the home page to Discover and hides staff navigation', async () => {
    tokenStore.set('t')
    mockApi({
      '/api/auth/me': memberUser,
      '/api/settings': settings,
      '/api/books': { content: [], page: 0, size: 24, totalElements: 0, totalPages: 0 },
      '/api/books/genres': [],
      '/api/notifications/unread-count': { count: 0 },
    })
    renderAt('/')
    expect(await screen.findByRole('heading', { name: 'Find your next great read' })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /Browse/ }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: /Paid/ }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('link', { name: 'Circulation' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /account/i }).length).toBeGreaterThan(0)
  })

  it('shows visitors a landing page with ways in and the paid books section', async () => {
    tokenStore.clear()
    mockApi({
      '/api/settings': { ...settings, allowRegistration: true },
      '/api/books': {
        content: [
          {
            id: 9,
            isbn: null,
            title: 'Clean Code',
            subtitle: null,
            authors: 'Robert C. Martin',
            genre: 'Technology',
            language: 'English',
            publishedYear: 2008,
            coverUrl: null,
            totalCopies: 1,
            availableCopies: 1,
            averageRating: 0,
            ratingCount: 0,
            price: 899,
          },
        ],
        page: 0,
        size: 6,
        totalElements: 1,
        totalPages: 1,
      },
      '/api/books/genres': [{ genre: 'Technology', count: 1 }],
    })
    renderAt('/')
    expect(await screen.findByRole('heading', { name: /City Library/ })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /Join free|Create a free account/ })[0]).toHaveAttribute('href', '/register')
    expect(screen.getAllByRole('link', { name: /Paid books/ }).some((a) => a.getAttribute('href') === '/paid')).toBe(true)
    expect((await screen.findAllByText('₹899')).length).toBeGreaterThan(0)
  })

  it('sends staff from the home page to the dashboard', async () => {
    tokenStore.set('t')
    mockApi({
      '/api/auth/me': staffUser,
      '/api/settings': settings,
      '/api/dashboard': dashboard,
      '/api/dashboard/analytics': analytics,
      '/api/dashboard/activity': [],
      '/api/books/genres': [],
      '/api/notifications/unread-count': { count: 0 },
    })
    renderAt('/')
    expect(await screen.findByRole('link', { name: /Atomic Habits/ })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /Overview/ })[0]).toHaveAttribute('href', '/dashboard')
  })

  it('shows a book page with the hold button and the member’s loan', async () => {
    tokenStore.set('t')
    const book: BookDetail = {
      id: 5,
      isbn: '9780441172719',
      title: 'Dune',
      subtitle: null,
      authors: 'Frank Herbert',
      genre: 'Science Fiction',
      language: 'English',
      publishedYear: 1965,
      coverUrl: null,
      totalCopies: 2,
      availableCopies: 0,
      averageRating: 4.5,
      ratingCount: 2,
      publisher: 'Chilton',
      pages: 412,
      description: 'Spice.',
      tags: ['classic'],
      createdAt: '2026-01-01T00:00:00Z',
      copies: [],
      holdQueueLength: 1,
      myHold: null,
      myLoan: null,
      myReview: null,
      readUrl: 'https://www.gutenberg.org/ebooks/10007',
      readable: true,
      favorite: false,
      myProgress: 42,
    }
    mockApi({
      '/api/auth/me': memberUser,
      '/api/settings': settings,
      '/api/books/5': book,
      '/api/books/5/reviews': [],
      '/api/books/5/similar': [],
      '/api/notifications/unread-count': { count: 0 },
    })
    renderAt('/books/5')
    expect(await screen.findByRole('heading', { name: 'Dune' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Place a hold/ })).toBeInTheDocument()
    expect(screen.getByText('All copies on loan')).toBeInTheDocument()
    expect(screen.getByText('#classic')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Continue reading/ })).toHaveAttribute('href', '/books/5/read')
    expect(screen.getByText('42%')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save to my shelf' })).toBeInTheDocument()
  })
})
