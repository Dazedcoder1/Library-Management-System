import type { ReactElement } from 'react'
import { render } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient } from '@tanstack/react-query'
import { vi } from 'vitest'
import { AppProviders } from '../AppProviders'
import type { User } from '../api/types'

export const memberUser: User = {
  id: 3,
  email: 'member@library.local',
  fullName: 'Asha Verma',
  phone: null,
  role: 'MEMBER',
  cardNumber: 'LIB-000003',
  status: 'ACTIVE',
  createdAt: '2026-01-01T00:00:00Z',
  activeLoans: 1,
  overdueLoans: 0,
  outstandingFines: 0,
}

export const staffUser: User = { ...memberUser, id: 2, role: 'LIBRARIAN', fullName: 'Lena Librarian', email: 'librarian@library.local' }

type Handler = (url: URL, init?: RequestInit) => unknown

/** Replaces fetch with a router of path -> JSON body. Unmatched paths return 404. */
export function mockApi(routes: Record<string, Handler | unknown>) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost')
    const key = Object.keys(routes).find((k) => k === url.pathname || k === `${init?.method ?? 'GET'} ${url.pathname}`)
    if (!key) {
      return new Response(JSON.stringify({ status: 404, error: 'Not Found', message: 'Not found' }), { status: 404 })
    }
    const value = routes[key]
    const body = typeof value === 'function' ? (value as Handler)(url, init) : value
    if (body instanceof Response) return body
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

export function renderApp(ui: ReactElement, { route = '/', path = '*' }: { route?: string; path?: string } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter initialEntries={[route]}>
      <AppProviders client={client}>
        <Routes>
          <Route path={path} element={ui} />
          <Route path="/login" element={<p>Login page</p>} />
          <Route path="/catalogue" element={<p>Catalogue page</p>} />
        </Routes>
      </AppProviders>
    </MemoryRouter>,
  )
}
