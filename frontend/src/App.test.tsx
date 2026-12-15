import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient } from '@tanstack/react-query'
import { App } from './App'
import { AppProviders } from './AppProviders'
import { tokenStore } from './api/client'
import type { BookDetail, Dashboard } from './api/types'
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
  recentActivity: [{ id: 1, actorName: 'Lena Librarian', action: 'CHECKOUT', details: 'checked out Dune to Asha Verma', createdAt: '2026-12-14T10:00:00Z' }],
}

describe('App', () => {
  it('shows the staff dashboard with stats, charts data and activity', async () => {
    tokenStore.set('t')
    mockApi({
      '/api/auth/me': staffUser,
      '/api/settings': settings,
      '/api/dashboard': dashboard,
      '/api/notifications/unread-count': { count: 2 },
    })
    renderAt('/')
    expect(await screen.findByRole('link', { name: /Atomic Habits/ })).toHaveAttribute('href', '/books/7')
    expect(screen.getByText('42')).toBeInTheDocument()
    expect(screen.getByText('₹150.00')).toBeInTheDocument()
    expect(screen.getByText('checked out Dune to Asha Verma')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Notifications, 2 unread' })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /Circulation/ }).length).toBeGreaterThan(0)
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
    expect(await screen.findByRole('heading', { name: /Your library/ })).toBeInTheDocument()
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
      '/api/notifications/unread-count': { count: 0 },
    })
    renderAt('/')
    expect(await screen.findByRole('link', { name: /Atomic Habits/ })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /Dashboard/ })[0]).toHaveAttribute('href', '/dashboard')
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
