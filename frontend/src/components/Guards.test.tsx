import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { RequireAuth, RequireStaff } from './Guards'
import { tokenStore } from '../api/client'
import { memberUser, mockApi, renderApp, staffUser } from '../test/utils'

afterEach(() => vi.unstubAllGlobals())

describe('route guards', () => {
  it('sends signed-out visitors to the login page', async () => {
    mockApi({})
    renderApp(
      <RequireAuth>
        <p>Secret</p>
      </RequireAuth>,
      { route: '/account' },
    )
    expect(await screen.findByText('Login page')).toBeInTheDocument()
    expect(screen.queryByText('Secret')).not.toBeInTheDocument()
  })

  it('keeps members out of staff pages', async () => {
    tokenStore.set('member-token')
    mockApi({ '/api/auth/me': memberUser, '/api/settings': {} })
    renderApp(
      <RequireStaff>
        <p>Circulation desk</p>
      </RequireStaff>,
      { route: '/circulation' },
    )
    expect(await screen.findByText('Catalogue page')).toBeInTheDocument()
    expect(screen.queryByText('Circulation desk')).not.toBeInTheDocument()
  })

  it('lets librarians into staff pages', async () => {
    tokenStore.set('staff-token')
    mockApi({ '/api/auth/me': staffUser })
    renderApp(
      <RequireStaff>
        <p>Circulation desk</p>
      </RequireStaff>,
      { route: '/circulation' },
    )
    expect(await screen.findByText('Circulation desk')).toBeInTheDocument()
  })
})
