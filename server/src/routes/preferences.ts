import type { Hono } from 'hono'
import type { Db } from '../db'
import { one } from '../db'
import { ApiException } from '../errors'
import type { AppEnv } from '../http'
import { deps, readJson, staff } from '../http'
import { MUTABLE_ALERTS } from '../model'
import { Check } from '../validate'

export const TABLE_DENSITIES = ['comfortable', 'compact'] as const
export const CATALOGUE_VIEWS = ['grid', 'list'] as const
export const CIRCULATION_TABS = ['ACTIVE', 'OVERDUE', 'RETURNED', 'LOST', 'ALL'] as const
export const DASHBOARD_RANGES = ['7', '30', '90', '365'] as const

/** A staff member's own preferences. Library-wide lending rules stay in the admin's settings. */
export interface StaffPreferences {
  tableDensity: (typeof TABLE_DENSITIES)[number]
  catalogueView: (typeof CATALOGUE_VIEWS)[number]
  circulationTab: (typeof CIRCULATION_TABS)[number]
  dashboardRange: (typeof DASHBOARD_RANGES)[number]
  mutedAlerts: string[]
  reduceMotion: boolean
  largerText: boolean
}

export const DEFAULT_PREFERENCES: StaffPreferences = {
  tableDensity: 'comfortable',
  catalogueView: 'grid',
  circulationTab: 'ACTIVE',
  dashboardRange: '30',
  mutedAlerts: [],
  reduceMotion: false,
  largerText: false,
}

/** Reads what is saved, keeping only values that are still allowed, so an old or damaged row can't break a page. */
export async function loadPreferences(db: Db, userId: number): Promise<StaffPreferences> {
  const row = await one<{ prefs: string }>(db, 'select prefs from staff_preferences where user_id = $1', [userId])
  let saved: Record<string, unknown> = {}
  try {
    const parsed = row ? JSON.parse(row.prefs) : {}
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) saved = parsed
  } catch {
    saved = {}
  }
  const pick = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback)
  return {
    tableDensity: pick(saved.tableDensity, TABLE_DENSITIES, DEFAULT_PREFERENCES.tableDensity),
    catalogueView: pick(saved.catalogueView, CATALOGUE_VIEWS, DEFAULT_PREFERENCES.catalogueView),
    circulationTab: pick(saved.circulationTab, CIRCULATION_TABS, DEFAULT_PREFERENCES.circulationTab),
    dashboardRange: pick(saved.dashboardRange, DASHBOARD_RANGES, DEFAULT_PREFERENCES.dashboardRange),
    mutedAlerts: Array.isArray(saved.mutedAlerts)
      ? MUTABLE_ALERTS.filter((a) => (saved.mutedAlerts as unknown[]).includes(a))
      : [],
    reduceMotion: saved.reduceMotion === true,
    largerText: saved.largerText === true,
  }
}

export function preferenceRoutes(app: Hono<AppEnv>) {
  app.get('/api/me/preferences', async (c) => {
    const user = staff(c)
    return c.json(await loadPreferences(deps(c).db, user.id))
  })

  /** Saves the preferences sent; anything left out keeps its current value. */
  app.put('/api/me/preferences', async (c) => {
    const user = staff(c)
    const { db, now } = deps(c)
    const v = new Check(await readJson(c))
    const tableDensity = v.oneOf('tableDensity', TABLE_DENSITIES)
    const catalogueView = v.oneOf('catalogueView', CATALOGUE_VIEWS)
    const circulationTab = v.oneOf('circulationTab', CIRCULATION_TABS)
    const dashboardRange = v.oneOf('dashboardRange', DASHBOARD_RANGES)
    const mutedAlerts = v.strList('mutedAlerts', 40)
    const reduceMotion = v.bool('reduceMotion')
    const largerText = v.bool('largerText')
    v.done()
    if (mutedAlerts && mutedAlerts.some((a) => !(MUTABLE_ALERTS as readonly string[]).includes(a))) {
      throw new ApiException(400, 'Announcements from an admin always arrive, and other alert kinds must be ones the library sends.')
    }
    const prefs = await db.tx(async (tx) => {
      const current = await loadPreferences(tx, user.id)
      const next: StaffPreferences = {
        tableDensity: tableDensity ?? current.tableDensity,
        catalogueView: catalogueView ?? current.catalogueView,
        circulationTab: circulationTab ?? current.circulationTab,
        dashboardRange: dashboardRange ?? current.dashboardRange,
        mutedAlerts: mutedAlerts ? MUTABLE_ALERTS.filter((a) => mutedAlerts.includes(a)) : current.mutedAlerts,
        reduceMotion: reduceMotion ?? current.reduceMotion,
        largerText: largerText ?? current.largerText,
      }
      await tx.query(
        `insert into staff_preferences (user_id, prefs, updated_at) values ($1, $2, $3)
         on conflict (user_id) do update set prefs = excluded.prefs, updated_at = excluded.updated_at`,
        [user.id, JSON.stringify(next), now()],
      )
      return next
    })
    return c.json(prefs)
  })
}
