import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../hooks/auth'
import { useSetupStatus } from '../hooks/setup'
import { ApiError, errorMessage } from '../api/client'
import { Button, Field, Input, Spinner } from '../components/ui'
import { AuthShell } from './AuthShell'

/** First run of a new library: creates the admin account and names the library. */
export function SetupPage() {
  const { setup } = useAuth()
  const { status, loading } = useSetupStatus()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [form, setForm] = useState({ libraryName: '', fullName: '', email: '', password: '', confirm: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner className="size-6" />
      </div>
    )
  }
  if (status && !status.needsSetup) return <Navigate to="/login" replace />

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    const errors: Record<string, string> = {}
    if (form.password.length < 8) errors.password = 'Use at least 8 characters'
    else if (form.password !== form.confirm) errors.confirm = "The passwords don't match"
    setFieldErrors(errors)
    if (Object.keys(errors).length) return
    setBusy(true)
    try {
      await setup({
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        password: form.password,
        libraryName: form.libraryName.trim() || undefined,
      })
      queryClient.setQueryData(['setup-status'], { needsSetup: false, demoAccounts: false })
      navigate('/admin', { replace: true })
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) setFieldErrors(err.fieldErrors)
      if (err instanceof ApiError && err.status === 409) {
        void queryClient.invalidateQueries({ queryKey: ['setup-status'] })
      }
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell
      title="Set up your library"
      subtitle="Create the admin account. You'll use it to run the library, add staff and manage members."
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
            {error}
          </div>
        )}
        <Field label="Library name (optional)" error={fieldErrors.libraryName}>
          {(id) => <Input id={id} placeholder="Shelfwise Library" value={form.libraryName} onChange={set('libraryName')} />}
        </Field>
        <Field label="Your name" error={fieldErrors.fullName}>
          {(id) => <Input id={id} autoComplete="name" required value={form.fullName} onChange={set('fullName')} />}
        </Field>
        <Field label="Admin email" error={fieldErrors.email}>
          {(id) => <Input id={id} type="email" autoComplete="email" required value={form.email} onChange={set('email')} />}
        </Field>
        <Field label="Admin password" hint="At least 8 characters" error={fieldErrors.password}>
          {(id) => (
            <Input id={id} type="password" autoComplete="new-password" required value={form.password} onChange={set('password')} />
          )}
        </Field>
        <Field label="Confirm password" error={fieldErrors.confirm}>
          {(id) => (
            <Input id={id} type="password" autoComplete="new-password" required value={form.confirm} onChange={set('confirm')} />
          )}
        </Field>
        <Button type="submit" className="w-full" size="lg" loading={busy}>
          Create admin account
        </Button>
      </form>
    </AuthShell>
  )
}

export default SetupPage
