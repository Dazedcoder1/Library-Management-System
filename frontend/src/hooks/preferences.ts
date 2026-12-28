import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { preferencesApi } from '../api/endpoints'
import type { StaffPreferences } from '../api/types'
import { useAuth } from './auth'

export const DEFAULT_PREFERENCES: StaffPreferences = {
  tableDensity: 'comfortable',
  catalogueView: 'grid',
  circulationTab: 'ACTIVE',
  dashboardRange: '30',
  mutedAlerts: [],
  reduceMotion: false,
  largerText: false,
}

/** The signed-in staff member's preferences, or the defaults for anyone else and while they load. */
export function usePreferences(): { prefs: StaffPreferences; loaded: boolean } {
  const { isStaff } = useAuth()
  const query = useQuery({ queryKey: ['preferences'], queryFn: preferencesApi.get, enabled: isStaff, staleTime: 10 * 60_000 })
  return { prefs: query.data ?? DEFAULT_PREFERENCES, loaded: !isStaff || query.data !== undefined || query.isError }
}

/** Puts table density, reduced motion and text size on the page, so every table and animation follows them. */
export function usePreferenceEffects() {
  const { prefs } = usePreferences()
  useEffect(() => {
    const root = document.documentElement
    root.dataset.density = prefs.tableDensity
    if (prefs.reduceMotion) root.dataset.motion = 'reduce'
    else delete root.dataset.motion
    if (prefs.largerText) root.dataset.text = 'large'
    else delete root.dataset.text
    return () => {
      delete root.dataset.density
      delete root.dataset.motion
      delete root.dataset.text
    }
  }, [prefs.tableDensity, prefs.reduceMotion, prefs.largerText])
}
