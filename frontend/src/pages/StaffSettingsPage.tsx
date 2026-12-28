import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { preferencesApi } from '../api/endpoints'
import type { StaffAlertType, StaffPreferences } from '../api/types'
import { errorMessage } from '../api/client'
import { useAuth } from '../hooks/auth'
import { useTheme, type ThemeChoice } from '../hooks/theme'
import { useToast } from '../hooks/toast'
import { Button, Card, CardHeader, EmptyState, Field, PageHeader, Select, Skeleton, Tabs } from '../components/ui'
import { STAFF_CATEGORIES } from './NotificationsPage'

const SettingsPage = lazy(() => import('./SettingsPage'))

const CATALOGUE_KEY = 'shelfwise.catalogueView'
type Section = 'me' | 'library'

/** Staff settings: everyone's own preferences, and for admins the library's lending rules. */
export default function StaffSettingsPage() {
  const { isAdmin } = useAuth()
  const [params, setParams] = useSearchParams()
  const section: Section = isAdmin && params.get('section') === 'library' ? 'library' : 'me'
  return (
    <>
      <PageHeader
        title="Settings"
        description={
          isAdmin ? 'Your own preferences, and the lending rules for the whole library.' : 'Your own preferences. Lending rules are set by an admin.'
        }
      />
      {isAdmin && (
        <Tabs<Section>
          className="mb-6"
          value={section}
          onChange={(v) => setParams(v === 'library' ? { section: 'library' } : {}, { replace: true })}
          items={[
            { value: 'me', label: 'My preferences' },
            { value: 'library', label: 'Library rules' },
          ]}
        />
      )}
      {section === 'library' ? (
        <Suspense fallback={<Skeleton className="h-96" />}>
          <SettingsPage embedded />
        </Suspense>
      ) : (
        <PreferencesForm />
      )}
    </>
  )
}

function PreferencesForm() {
  const qc = useQueryClient()
  const toast = useToast()
  const { theme, setTheme } = useTheme()
  const query = useQuery({ queryKey: ['preferences'], queryFn: preferencesApi.get })
  const [form, setForm] = useState<StaffPreferences | null>(null)
  useEffect(() => {
    if (query.data) setForm(query.data)
  }, [query.data])

  const save = useMutation({
    mutationFn: (prefs: StaffPreferences) => preferencesApi.save(prefs),
    onSuccess: (saved) => {
      qc.setQueryData(['preferences'], saved)
      // A view chosen on this device would hide the new default, so the saved one takes over.
      try {
        localStorage.removeItem(CATALOGUE_KEY)
      } catch {
        /* ignore */
      }
      toast.success('Preferences saved')
    },
    onError: (e) => toast.error(e),
  })

  if (query.isError) return <EmptyState title="Couldn't load your preferences" description={errorMessage(query.error)} />
  if (!form) return <Skeleton className="h-96" />

  const set = <K extends keyof StaffPreferences>(key: K, value: StaffPreferences[K]) => setForm({ ...form, [key]: value })
  const toggleAlert = (a: StaffAlertType, on: boolean) => set('mutedAlerts', on ? form.mutedAlerts.filter((m) => m !== a) : [...form.mutedAlerts, a])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(form)
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <Card>
        <CardHeader title="Pages and tables" description="How the workspace opens for you, on every device you sign in on." />
        <div className="grid gap-5 p-5 sm:grid-cols-2">
          <Field label="Table rows">
            {(id) => (
              <Select id={id} value={form.tableDensity} onChange={(e) => set('tableDensity', e.target.value as StaffPreferences['tableDensity'])}>
                <option value="comfortable">Comfortable</option>
                <option value="compact">Compact, to see more rows at once</option>
              </Select>
            )}
          </Field>
          <Field label="Book inventory opens as">
            {(id) => (
              <Select id={id} value={form.catalogueView} onChange={(e) => set('catalogueView', e.target.value as StaffPreferences['catalogueView'])}>
                <option value="grid">Covers</option>
                <option value="list">A list</option>
              </Select>
            )}
          </Field>
          <Field label="Circulation desk shows first">
            {(id) => (
              <Select id={id} value={form.circulationTab} onChange={(e) => set('circulationTab', e.target.value as StaffPreferences['circulationTab'])}>
                <option value="ACTIVE">Books on loan</option>
                <option value="OVERDUE">Overdue books</option>
                <option value="RETURNED">Returned books</option>
                <option value="LOST">Lost books</option>
                <option value="ALL">Every loan</option>
              </Select>
            )}
          </Field>
          <Field label="Overview dates">
            {(id) => (
              <Select id={id} value={form.dashboardRange} onChange={(e) => set('dashboardRange', e.target.value as StaffPreferences['dashboardRange'])}>
                <option value="7">Last 7 days</option>
                <option value="30">Last 30 days</option>
                <option value="90">Last 90 days</option>
                <option value="365">Last 12 months</option>
              </Select>
            )}
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader title="Alerts" description="Which staff alerts reach you. Announcements from an admin always arrive." />
        <fieldset className="grid gap-3 p-5 sm:grid-cols-2">
          <legend className="sr-only">Alerts you get</legend>
          {STAFF_CATEGORIES.filter((c) => c.value !== 'STAFF_ANNOUNCE').map((c) => (
            <label key={c.value} className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                className="size-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                checked={!form.mutedAlerts.includes(c.value)}
                onChange={(e) => toggleAlert(c.value, e.target.checked)}
              />
              {c.label}
            </label>
          ))}
        </fieldset>
      </Card>

      <Card>
        <CardHeader title="Display and accessibility" description="Theme is kept on this device. Motion and text size follow you." />
        <div className="grid gap-5 p-5 sm:grid-cols-2">
          <Field label="Theme">
            {(id) => (
              <Select id={id} value={theme} onChange={(e) => setTheme(e.target.value as ThemeChoice)}>
                <option value="system">Same as this device</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </Select>
            )}
          </Field>
          <div className="space-y-3 self-end">
            <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                className="size-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                checked={form.reduceMotion}
                onChange={(e) => set('reduceMotion', e.target.checked)}
              />
              Turn off animations
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                className="size-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                checked={form.largerText}
                onChange={(e) => set('largerText', e.target.checked)}
              />
              Larger text
            </label>
          </div>
        </div>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" loading={save.isPending}>
          Save preferences
        </Button>
      </div>
    </form>
  )
}
