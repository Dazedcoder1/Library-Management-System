import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SetupPage } from './SetupPage'
import { memberUser, mockApi, renderApp } from '../test/utils'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('SetupPage', () => {
  it('creates the admin account on a new library', async () => {
    const admin = { ...memberUser, id: 1, role: 'ADMIN', fullName: 'Asha Rao', email: 'asha@example.com' }
    const fetchMock = mockApi({
      '/api/auth/setup': (_url: URL, init?: RequestInit) =>
        init?.method === 'POST'
          ? { token: 'tok', expiresAt: '2026-12-31T00:00:00Z', user: admin }
          : { needsSetup: true, demoAccounts: false },
      '/api/settings': {},
    })
    renderApp(<SetupPage />, { route: '/setup', path: '/setup' })

    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Library name (optional)'), 'City Library')
    await user.type(screen.getByLabelText('Your name'), 'Asha Rao')
    await user.type(screen.getByLabelText('Admin email'), 'asha@example.com')
    await user.type(screen.getByLabelText('Admin password'), 'a-long-password')
    await user.type(screen.getByLabelText('Confirm password'), 'a-long-passwrd')
    await user.click(screen.getByRole('button', { name: 'Create admin account' }))
    expect(await screen.findByText("The passwords don't match")).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Confirm password'))
    await user.type(screen.getByLabelText('Confirm password'), 'a-long-password')
    await user.click(screen.getByRole('button', { name: 'Create admin account' }))

    await waitFor(() => expect(localStorage.getItem('shelfwise.token')).toBe('tok'))
    const post = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'POST')
    expect(JSON.parse(String((post![1] as RequestInit).body))).toEqual({
      fullName: 'Asha Rao',
      email: 'asha@example.com',
      password: 'a-long-password',
      libraryName: 'City Library',
    })
  })

  it('sends people to sign in once the library is set up', async () => {
    mockApi({ '/api/auth/setup': { needsSetup: false, demoAccounts: false }, '/api/settings': {} })
    renderApp(<SetupPage />, { route: '/setup', path: '/setup' })
    expect(await screen.findByText('Login page')).toBeInTheDocument()
  })
})
