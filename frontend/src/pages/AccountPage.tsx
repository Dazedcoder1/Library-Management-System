import { code128Path } from '../lib/code128'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AlarmClock, BookCopy, BookMarked, IdCard, Library, Receipt, TriangleAlert } from 'lucide-react'
import { authApi, meApi } from '../api/endpoints'
import { useAuth } from '../hooks/auth'
import { useToast } from '../hooks/toast'
import { useMoney, useSettings } from '../hooks/settings'
import { formatDate, titleCase } from '../lib/format'
import { Avatar } from '../components/Avatar'
import { LoansTable } from '../components/LoansTable'
import { HoldsTable } from '../components/HoldsTable'
import { FinesTable } from '../components/FinesTable'
import { StatCard } from '../components/StatCard'
import { Button, Card, CardHeader, EmptyState, Field, Input, PageHeader, Skeleton, Tabs } from '../components/ui'

function ProfileCard() {
  const { user, setUser } = useAuth()
  const toast = useToast()
  const [fullName, setFullName] = useState(user?.fullName ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!fullName.trim()) {
      toast.error('Name is required')
      return
    }
    setBusy(true)
    try {
      setUser(await authApi.updateMe({ fullName: fullName.trim(), phone: phone.trim() || null }))
      toast.success('Profile saved')
    } catch (err) {
      toast.error(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader title="Profile" description={user?.email} />
      <form onSubmit={submit} className="space-y-4 p-5">
        <Field label="Full name">{(id) => <Input id={id} value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" />}</Field>
        <Field label="Phone">{(id) => <Input id={id} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />}</Field>
        <Button type="submit" loading={busy}>
          Save profile
        </Button>
      </form>
    </Card>
  )
}

function PasswordCard() {
  const toast = useToast()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (next.length < 8) return setError('Use at least 8 characters for the new password')
    if (next !== confirm) return setError("The new passwords don't match")
    setBusy(true)
    try {
      await authApi.changePassword({ currentPassword: current, newPassword: next })
      toast.success('Password changed')
      setCurrent('')
      setNext('')
      setConfirm('')
    } catch (err) {
      toast.error(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader title="Change password" />
      <form onSubmit={submit} className="space-y-4 p-5">
        <Field label="Current password">
          {(id) => <Input id={id} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}
        </Field>
        <Field label="New password">
          {(id) => <Input id={id} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />}
        </Field>
        <Field label="Confirm new password" error={error ?? undefined}>
          {(id) => <Input id={id} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
        </Field>
        <Button type="submit" variant="secondary" loading={busy}>
          Change password
        </Button>
      </form>
    </Card>
  )
}

type Tab = 'loans' | 'holds' | 'fines' | 'history'

/** The card number as a barcode, so the desk can scan it from a phone instead of typing. */
function CardBarcode({ value }: { value: string }) {
  let bars: { d: string; width: number }
  try {
    bars = code128Path(value)
  } catch {
    return null
  }
  return (
    <div className="relative mt-4 rounded-lg bg-white px-3 py-2">
      <svg viewBox={`0 0 ${bars.width} 40`} className="h-14 w-full" role="img" aria-label={`Barcode for card ${value}`} preserveAspectRatio="none">
        <path d={bars.d} fill="#171614" />
      </svg>
    </div>
  )
}

export default function AccountPage() {
  const { user } = useAuth()
  const money = useMoney()
  const settings = useSettings()
  const [tab, setTab] = useState<Tab>('loans')

  const summary = useQuery({ queryKey: ['me', 'summary'], queryFn: meApi.summary })
  const loans = useQuery({ queryKey: ['me', 'loans', 'ACTIVE'], queryFn: () => meApi.loans('ACTIVE') })
  const holds = useQuery({ queryKey: ['me', 'holds'], queryFn: meApi.holds })
  const fines = useQuery({ queryKey: ['me', 'fines'], queryFn: meApi.fines })
  const history = useQuery({ queryKey: ['me', 'loans', 'HISTORY'], queryFn: () => meApi.loans('HISTORY'), enabled: tab === 'history' })

  if (!user) return null
  const s = summary.data
  const blocked = s && settings.fineBlockThreshold > 0 && s.outstandingFines >= settings.fineBlockThreshold

  return (
    <>
      <PageHeader title="My account" description="Your loans, holds and library card." />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          {blocked && (
            <div role="alert" className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
              <TriangleAlert className="mt-0.5 size-5 shrink-0" />
              <p>
                You have {money(s.outstandingFines)} in unpaid fines. Borrowing, renewing and new holds are paused until they're paid at the desk.
              </p>
            </div>
          )}
          {!s ? (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-24" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <StatCard label="On loan" value={s.activeLoans} hint={s.dueSoon ? `${s.dueSoon} due soon` : undefined} icon={<BookCopy className="size-5" />} tone="blue" />
              <StatCard label="Overdue" value={s.overdueLoans} icon={<AlarmClock className="size-5" />} tone={s.overdueLoans ? 'red' : 'green'} />
              <StatCard label="Holds" value={s.holdsReady + s.holdsWaiting} hint={s.holdsReady ? `${s.holdsReady} ready to collect` : undefined} icon={<BookMarked className="size-5" />} tone="violet" />
              <StatCard label="Fines" value={money(s.outstandingFines)} icon={<Receipt className="size-5" />} tone={s.outstandingFines ? 'red' : 'green'} />
            </div>
          )}

          <Card>
            <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <Tabs
                value={tab}
                onChange={setTab}
                items={[
                  { value: 'loans', label: 'On loan', count: loans.data?.length },
                  { value: 'holds', label: 'Holds', count: holds.data?.length },
                  { value: 'fines', label: 'Fines', count: fines.data?.length },
                  { value: 'history', label: 'History' },
                ]}
              />
            </div>
            {tab === 'loans' &&
              (loans.data ? (
                loans.data.length ? (
                  <LoansTable loans={loans.data} />
                ) : (
                  <EmptyState
                    icon={<Library className="size-5" />}
                    title="No books on loan"
                    description="Find something to read and place a hold. We'll set it aside for you."
                    action={
                      <Link to="/catalogue">
                        <Button>Browse the catalogue</Button>
                      </Link>
                    }
                  />
                )
              ) : (
                <Skeleton className="m-5 h-24" />
              ))}
            {tab === 'holds' && (holds.data ? <HoldsTable holds={holds.data} emptyTitle="You have no holds" /> : <Skeleton className="m-5 h-24" />)}
            {tab === 'fines' && (fines.data ? <FinesTable fines={fines.data} emptyTitle="No fines. Thanks for returning on time!" /> : <Skeleton className="m-5 h-24" />)}
            {tab === 'history' &&
              (history.data ? <LoansTable loans={history.data} allowRenew={false} emptyTitle="No past loans yet" /> : <Skeleton className="m-5 h-24" />)}
          </Card>
        </div>

        <div className="space-y-6">
          <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 p-5 text-white shadow-lg shadow-indigo-500/20">
            <div className="absolute -right-10 -top-10 size-40 rounded-full bg-white/10" aria-hidden />
            <div className="relative flex items-center gap-3">
              <Avatar name={user.fullName} className="size-11 ring-2 ring-white/40" />
              <div className="min-w-0">
                <p className="truncate font-semibold">{user.fullName}</p>
                <p className="text-xs text-indigo-100">{titleCase(user.role)}</p>
              </div>
            </div>
            <div className="relative mt-6 flex items-end justify-between">
              <div>
                <p className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-indigo-100">
                  <IdCard className="size-3.5" /> Library card
                </p>
                <p className="mt-0.5 font-mono text-lg tracking-wider">{user.cardNumber}</p>
              </div>
              <p className="text-right text-[11px] text-indigo-100">Since {formatDate(user.createdAt)}</p>
            </div>
            <CardBarcode value={user.cardNumber} />
          </div>
          <ProfileCard />
          <PasswordCard />
        </div>
      </div>
    </>
  )
}
