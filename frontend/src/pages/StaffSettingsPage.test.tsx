import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import StaffSettingsPage from './StaffSettingsPage'
import { tokenStore } from '../api/client'
import type { StaffPreferences, User } from '../api/types'
import { mockApi, renderApp, staffUser } from '../test/utils'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  tokenStore.clear()
  document.documentElement.removeAttribute('data-density')
})

const prefs: StaffPreferences = {
  tableDensity: 'comfortable',
  catalogueView: 'grid',
  circulationTab: 'ACTIVE',
  dashboardRange: '30',
  mutedAlerts: ['STAFF_PAYMENT'],
  reduceMotion: false,
  largerText: false,
}

function setup(user: User = staffUser) {
  tokenStore.set('token')
  const save = vi.fn((_url: URL, init?: RequestInit) => ({ ...prefs, ...JSON.parse(String(init?.body)) }))
  mockApi({ '/api/auth/me': user, 'GET /api/me/preferences': prefs, 'PUT /api/me/preferences': save })
  return { save }
}

describe('staff settings', () => {
  it('shows the saved preferences and saves changes, including which alerts arrive', async () => {
    const { save } = setup()
    renderApp(<StaffSettingsPage />)
    const density = await screen.findByLabelText('Table rows')
    expect(screen.getByRole('checkbox', { name: 'Payments' })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Overdue books' })).toBeChecked()
    expect(screen.queryByRole('checkbox', { name: 'Announcements' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Library rules' })).not.toBeInTheDocument()

    fireEvent.change(density, { target: { value: 'compact' } })
    fireEvent.change(screen.getByLabelText('Circulation desk shows first'), { target: { value: 'OVERDUE' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Payments' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Lost copies' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Larger text' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save preferences' }))

    await waitFor(() => expect(save).toHaveBeenCalled())
    const sent = JSON.parse(String((save.mock.calls[0] as unknown as [URL, RequestInit])[1].body))
    expect(sent).toMatchObject({ tableDensity: 'compact', circulationTab: 'OVERDUE', largerText: true, mutedAlerts: ['STAFF_LOST'] })
    expect(await screen.findByText('Preferences saved')).toBeInTheDocument()
  })

  it('gives admins the library rules as a second tab', async () => {
    setup({ ...staffUser, role: 'ADMIN' })
    renderApp(<StaffSettingsPage />)
    expect(await screen.findByRole('tab', { name: 'Library rules' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'My preferences' })).toHaveAttribute('aria-selected', 'true')
  })
})
