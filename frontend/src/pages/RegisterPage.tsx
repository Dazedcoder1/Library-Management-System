import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/auth'
import { useSettings } from '../hooks/settings'
import { ApiError, errorMessage } from '../api/client'
import { Button, Field, Input } from '../components/ui'
import { AuthShell } from './AuthShell'

export function RegisterPage() {
  const { register, user, loading } = useAuth()
  const { allowRegistration, libraryName } = useSettings()
  const navigate = useNavigate()
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', password: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  if (!loading && user) return <Navigate to="/catalogue" replace />

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setFieldErrors({})
    if (form.password.length < 8) {
      setFieldErrors({ password: 'Use at least 8 characters' })
      return
    }
    setBusy(true)
    try {
      await register({
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        password: form.password,
        phone: form.phone.trim() || undefined,
      })
      navigate('/catalogue', { replace: true })
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) setFieldErrors(err.fieldErrors)
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell
      title="Create your library account"
      subtitle={
        <>
          Already a member?{' '}
          <Link to="/login" className="font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400">
            Sign in
          </Link>
        </>
      }
    >
      {allowRegistration === false ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          New sign-ups are closed right now. Please ask {libraryName} for an account.
        </div>
      ) : (
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
            {error}
          </div>
        )}
        <Field label="Full name" error={fieldErrors.fullName}>
          {(id) => <Input id={id} autoComplete="name" required value={form.fullName} onChange={set('fullName')} />}
        </Field>
        <Field label="Email" error={fieldErrors.email}>
          {(id) => <Input id={id} type="email" autoComplete="email" required value={form.email} onChange={set('email')} />}
        </Field>
        <Field label="Phone (optional)" error={fieldErrors.phone}>
          {(id) => <Input id={id} type="tel" autoComplete="tel" value={form.phone} onChange={set('phone')} />}
        </Field>
        <Field label="Password" hint="At least 8 characters" error={fieldErrors.password}>
          {(id) => (
            <Input id={id} type="password" autoComplete="new-password" required value={form.password} onChange={set('password')} />
          )}
        </Field>
        <Button type="submit" className="w-full" size="lg" loading={busy}>
          Create account
        </Button>
      </form>
      )}
    </AuthShell>
  )
}
