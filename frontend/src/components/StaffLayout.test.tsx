import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient } from '@tanstack/react-query'
import { App } from '../App'
import { AppProviders } from '../AppProviders'
import { tokenStore } from '../api/client'
import { memberUser, mockApi, staffUser } from '../test/utils'
import { sectionFor, shortcutFor, subPageLabel, visibleStaffNav } from './staffNav'

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

const settings = {
  libraryName: 'City Library', currency: 'INR', loanDays: 14, renewalDays: 14, maxRenewals: 2, maxActiveLoans: 5,
  finePerDay: 5, maxFinePerLoan: 200, lostItemFee: 500, holdPickupDays: 3, fineBlockThreshold: 100,
}
const emptyPage = { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }
const dashboard = {
  totals: { titles: 1, copies: 1, availableCopies: 1, members: 1, activeLoans: 0, overdueLoans: 0, dueToday: 0, holdsWaiting: 0, holdsReady: 0, outstandingFines: 0 },
  loansByDay: [], popularBooks: [], genreBreakdown: [], recentActivity: [],
}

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

function asStaff(user = staffUser) {
  tokenStore.set('t')
  mockApi({
    '/api/auth/me': user,
    '/api/settings': settings,
    '/api/dashboard': dashboard,
    '/api/users': emptyPage,
    '/api/notifications/unread-count': { count: 0 },
  })
}

describe('staff navigation model', () => {
  const librarian = { isAdmin: false, librarianOn: false }
  const admin = { isAdmin: true, librarianOn: true }

  it('lists the workspace sections in the plan order', () => {
    const workspace = visibleStaffNav(librarian)[0]
    expect(workspace.items.map((i) => i.label)).toEqual([
      'Overview', 'Circulation desk', 'Book inventory', 'Manage copies', 'Members', 'Reservations', 'Fines and payments', 'Reports', 'Notifications', 'Settings',
    ])
    const all = visibleStaffNav(admin).flatMap((g) => g.items.map((i) => i.label))
    expect(all).toContain('Settings')
    expect(all).toContain('Admin portal')
    expect(all).toContain('Ask a librarian')
  })

  it('hides admin pages and the switched-off AI librarian from librarians', () => {
    const all = visibleStaffNav(librarian).flatMap((g) => g.items.map((i) => i.label))
    expect(all).not.toContain('Admin portal')
    expect(all).not.toContain('Ask a librarian')
    expect(visibleStaffNav(librarian).map((g) => g.label)).toEqual(['Workspace', 'For you'])
  })

  it('finds the section for nested pages', () => {
    expect(sectionFor('/books/12/edit', librarian)?.item.label).toBe('Book inventory')
    expect(sectionFor('/members/4', librarian)?.item.label).toBe('Members')
    expect(sectionFor('/membersx', librarian)).toBeNull()
    expect(sectionFor('/settings', librarian)?.item.label).toBe('Settings')
    expect(sectionFor('/admin', librarian)).toBeNull()
    expect(subPageLabel('/books/new')).toBe('Add a book')
    expect(subPageLabel('/members/4')).toBe('Member details')
    expect(subPageLabel('/members')).toBeNull()
  })

  it('maps shortcut letters only to pages the person may open', () => {
    expect(shortcutFor('m', librarian)?.to).toBe('/members')
    expect(shortcutFor('C', librarian)?.to).toBe('/circulation')
    expect(shortcutFor('s', librarian)?.to).toBe('/settings')
    expect(shortcutFor('a', librarian)).toBeNull()
    expect(shortcutFor('a', admin)?.to).toBe('/admin')
    expect(shortcutFor('s', admin)?.to).toBe('/settings')
    expect(shortcutFor('z', admin)).toBeNull()
  })
})

describe('staff layout', () => {
  it('shows the grouped sidebar with the current section marked', async () => {
    asStaff()
    renderAt('/dashboard')
    const sidebar = await screen.findByRole('complementary', { name: 'Staff sidebar' })
    expect(within(sidebar).getByText('Workspace')).toBeInTheDocument()
    expect(within(sidebar).getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
    expect(within(sidebar).getByRole('link', { name: 'Circulation desk' })).toHaveAttribute('href', '/circulation')
    expect(within(sidebar).getByRole('link', { name: 'Reservations' })).toHaveAttribute('href', '/holds')
    expect(within(sidebar).getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings')
    expect(within(sidebar).queryByRole('link', { name: 'Admin portal' })).not.toBeInTheDocument()
  })

  it('collapses the sidebar to icons, keeps the names for screen readers, and remembers the choice', async () => {
    asStaff()
    const { unmount } = renderAt('/dashboard')
    const sidebar = await screen.findByRole('complementary', { name: 'Staff sidebar' })
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Collapse sidebar' }))
    expect(localStorage.getItem('shelfwise.sidebar.collapsed')).toBe('true')
    const members = within(sidebar).getByRole('link', { name: 'Members' })
    expect(members).toHaveAttribute('title', 'Members')
    unmount()

    asStaff()
    renderAt('/dashboard')
    const again = await screen.findByRole('complementary', { name: 'Staff sidebar' })
    expect(within(again).getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('shows breadcrumbs that lead back to the section', async () => {
    asStaff()
    renderAt('/members/9')
    const crumbs = await screen.findByRole('navigation', { name: 'Breadcrumb' })
    expect(within(crumbs).getByText('Workspace')).toBeInTheDocument()
    expect(within(crumbs).getByRole('link', { name: 'Members' })).toHaveAttribute('href', '/members')
    expect(within(crumbs).getByText('Member details')).toHaveAttribute('aria-current', 'page')
  })

  it('jumps between sections with "g" and a letter, and lists the shortcuts with "?"', async () => {
    asStaff()
    renderAt('/dashboard')
    await screen.findByRole('complementary', { name: 'Staff sidebar' })
    fireEvent.keyDown(window, { key: 'g' })
    fireEvent.keyDown(window, { key: 'm' })
    await waitFor(() =>
      expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByText('Members')).toHaveAttribute('aria-current', 'page'),
    )

    fireEvent.keyDown(window, { key: '?' })
    const dialog = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })
    expect(within(dialog).getByText('Go to Circulation desk')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).not.toBeInTheDocument())
  })

  it('ignores shortcut letters typed into a text box', async () => {
    asStaff()
    renderAt('/dashboard')
    await screen.findByRole('complementary', { name: 'Staff sidebar' })
    const box = document.createElement('input')
    document.body.appendChild(box)
    fireEvent.keyDown(box, { key: 'g' })
    fireEvent.keyDown(box, { key: 'm' })
    fireEvent.keyDown(box, { key: '?' })
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByText('Overview')).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).not.toBeInTheDocument()
    box.remove()
  })

  it('keeps the member layout without staff breadcrumbs or shortcuts', async () => {
    tokenStore.set('t')
    mockApi({
      '/api/auth/me': memberUser,
      '/api/settings': settings,
      '/api/books': { ...emptyPage, size: 24 },
      '/api/books/genres': [],
      '/api/notifications/unread-count': { count: 0 },
    })
    renderAt('/catalogue')
    await screen.findAllByRole('link', { name: /Browse/ })
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).not.toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Staff sidebar' })).not.toBeInTheDocument()
    fireEvent.keyDown(window, { key: '?' })
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).not.toBeInTheDocument()
  })
})
