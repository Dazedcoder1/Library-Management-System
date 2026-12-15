import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth, isStaffRole } from '../hooks/auth'
import { errorMessage } from '../api/client'
import { Button, Field, Input } from '../components/ui'
import { AuthShell } from './AuthShell'
import { useSetupStatus } from '../hooks/setup'

const DEMO = [
  { label: 'Admin', email: 'admin@library.local', password: 'admin123' },
  { label: 'Librarian', email: 'librarian@library.local', password: 'librarian123' },
  { label: 'Member', email: 'member@library.local', password: 'member123' },
]

function safeNext(next: string | null): string | null {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : null
}

export function LoginPage() {
  const { login, user, loading } = useAuth()
  const { status } = useSetupStatus()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const next = safeNext(params.get('next'))

  if (!loading && user) return <Navigate to={next ?? (isStaffRole(user) ? '/dashboard' : '/discover')} replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const u = await login(email.trim(), password)
      navigate(next ?? (isStaffRole(u) ? '/dashboard' : '/discover'), { replace: true })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell
      title="Welcome back"
      subtitle={
        <>
          New here?{' '}
          <Link to="/register" className="font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400">
            Create a free account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
            {error}
          </div>
        )}
        <Field label="Email">
          {(id) => (
            <Input id={id} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          )}
        </Field>
        <Field label="Password">
          {(id) => (
            <Input
              id={id}
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" className="w-full" size="lg" loading={busy}>
          Sign in
        </Button>
      </form>

      {status?.demoAccounts && (
      <div className="mt-8 rounded-xl border border-dashed border-slate-200 p-4 dark:border-slate-800">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Trying the demo? Fill in an account:</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {DEMO.map((d) => (
            <Button
              key={d.email}
              variant="outline"
              size="sm"
              onClick={() => {
                setEmail(d.email)
                setPassword(d.password)
              }}
            >
              {d.label}
            </Button>
          ))}
        </div>
      </div>
      )}
      <p className="mt-6 text-center text-sm">
        <Link to="/catalogue" className="text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200">
          Browse the catalogue without signing in →
        </Link>
      </p>
    </AuthShell>
  )
}
