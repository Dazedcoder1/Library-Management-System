import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Award, CalendarDays, Flame, Lock, Plus, Trash2, Trophy, Users } from 'lucide-react'
import { challengesApi, readingApi } from '../api/endpoints'
import type { Challenge } from '../api/types'
import { useAuth } from '../hooks/auth'
import { useToast } from '../hooks/toast'
import { badgeStates, lastDays } from '../lib/badges'
import { cn } from '../lib/cn'
import { formatDate } from '../lib/format'
import { GoalCard } from '../components/GoalCard'
import { Modal } from '../components/Modal'
import { Reveal } from '../components/Reveal'
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input, PageHeader, Skeleton, Textarea } from '../components/ui'

/** Five weeks of reading days, one square a day, today last. */
function ReadingDays({ days }: { days: string[] }) {
  const read = new Set(days)
  const all = lastDays(35)
  return (
    <div>
      <div className="grid grid-cols-7 gap-1.5" role="img" aria-label={`Read on ${days.length} of the last 35 days`}>
        {all.map((d, i) => (
          <div
            key={d}
            title={`${formatDate(d)}${read.has(d) ? ': read' : ''}`}
            className={cn(
              'animate-fade-up aspect-square rounded-md',
              read.has(d) ? 'bg-amber-400 shadow-sm shadow-amber-500/30 dark:bg-amber-500' : 'bg-slate-100 dark:bg-slate-800',
              i === all.length - 1 && 'ring-2 ring-indigo-500 ring-offset-2 ring-offset-white dark:ring-offset-slate-900',
            )}
            style={{ animationDelay: `${i * 12}ms` }}
          />
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">The last five weeks. Today has a ring around it.</p>
    </div>
  )
}

function ChallengeCard({ c, staff, onChange, onRemove }: { c: Challenge; staff: boolean; onChange: (c: Challenge) => void; onRemove: () => void }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const pct = Math.min(100, (c.finished / c.goal) * 100)
  const toggle = async () => {
    setBusy(true)
    try {
      const next = await challengesApi.join(c.id, !c.joined)
      onChange(next)
      toast.success(next.joined ? `You joined ${c.title}` : `You left ${c.title}`)
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card className="flex flex-col p-5">
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300">
          <Trophy className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-slate-900 dark:text-white">{c.title}</h3>
            <Badge tone={c.status === 'ACTIVE' ? 'green' : c.status === 'UPCOMING' ? 'indigo' : 'gray'}>
              {c.status === 'ACTIVE' ? 'On now' : c.status === 'UPCOMING' ? 'Coming up' : 'Ended'}
            </Badge>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {c.goal} {c.goal === 1 ? 'book' : 'books'} · {formatDate(c.startsOn)} to {formatDate(c.endsOn)}
          </p>
          {c.description && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{c.description}</p>}
        </div>
        {staff && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Delete ${c.title}`}
            className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10"
          >
            <Trash2 className="size-4" />
          </button>
        )}
      </div>

      {c.joined && (
        <div className="mt-4">
          <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{c.finished >= c.goal ? 'Challenge complete!' : 'Your progress'}</span>
            <span className="tabular-nums">
              {c.finished} of {c.goal}
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div className="animate-grow-x h-full origin-left rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500" style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}

      {c.leaders.length > 0 && (
        <ol className="mt-4 space-y-1.5 text-sm">
          {c.leaders.slice(0, 5).map((l, i) => (
            <li key={i} className={cn('flex items-center gap-2 rounded-md px-2 py-1', l.you && 'bg-indigo-50 dark:bg-indigo-500/10')}>
              <span className="w-5 text-xs font-semibold tabular-nums text-slate-400">{i + 1}</span>
              <span className="flex-1 truncate text-slate-700 dark:text-slate-200">
                {l.name}
                {l.you && ' (you)'}
              </span>
              <span className="tabular-nums text-slate-500">{l.finished}</span>
            </li>
          ))}
        </ol>
      )}

      <div className="mt-auto flex items-center justify-between gap-3 pt-4">
        <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
          <Users className="size-3.5" /> {c.members} {c.members === 1 ? 'reader' : 'readers'}
        </span>
        {c.status !== 'ENDED' && (
          <Button size="sm" variant={c.joined ? 'outline' : 'primary'} onClick={toggle} loading={busy}>
            {c.joined ? 'Leave' : 'Join'}
          </Button>
        )}
      </div>
    </Card>
  )
}

function NewChallenge({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (c: Challenge) => void }) {
  const toast = useToast()
  const today = lastDays(1)[0]
  const [form, setForm] = useState({ title: '', description: '', goal: '3', startsOn: today, endsOn: '' })
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const c = await challengesApi.create({
        title: form.title.trim(),
        description: form.description.trim() || null,
        goal: Number(form.goal),
        startsOn: form.startsOn,
        endsOn: form.endsOn,
      })
      onCreated(c)
      toast.success(`${c.title} is open for members to join`)
      onClose()
    } catch (err) {
      toast.error(err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="New reading challenge" description="Members join and see a leaderboard of books finished between the dates.">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Name">{(id) => <Input id={id} value={form.title} onChange={set('title')} required maxLength={120} placeholder="Summer reading" />}</Field>
        <Field label="Description" hint="Optional">
          {(id) => <Textarea id={id} value={form.description} onChange={set('description')} rows={2} maxLength={1000} />}
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Books to finish">{(id) => <Input id={id} type="number" min={1} max={500} value={form.goal} onChange={set('goal')} required />}</Field>
          <Field label="Starts">{(id) => <Input id={id} type="date" value={form.startsOn} onChange={set('startsOn')} required />}</Field>
          <Field label="Ends">{(id) => <Input id={id} type="date" value={form.endsOn} min={form.startsOn} onChange={set('endsOn')} required />}</Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Create challenge
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export default function GoalsPage() {
  const { isStaff } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const stats = useQuery({ queryKey: ['my-stats'], queryFn: readingApi.stats })
  const challenges = useQuery({ queryKey: ['challenges'], queryFn: challengesApi.list })
  const [creating, setCreating] = useState(false)
  const list = challenges.data ?? []

  const replace = (c: Challenge) => qc.setQueryData<Challenge[]>(['challenges'], (old) => old?.map((x) => (x.id === c.id ? c : x)))
  const remove = async (c: Challenge) => {
    if (!window.confirm(`Delete ${c.title}? Members lose its leaderboard.`)) return
    try {
      await challengesApi.remove(c.id)
      qc.setQueryData<Challenge[]>(['challenges'], (old) => old?.filter((x) => x.id !== c.id))
      toast.success('Challenge deleted')
    } catch (e) {
      toast.error(e)
    }
  }

  const s = stats.data
  const badges = s ? badgeStates(s, list) : []
  const earned = badges.filter((b) => b.earned).length

  return (
    <>
      <PageHeader title="Reading goals" description="Your yearly goal, reading streak, badges and the library's reading challenges." />
      <GoalCard hideLink />

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_1.4fr]">
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                <Flame className="size-4 text-amber-500" /> Reading streak
              </span>
            }
          />
          {s ? (
            <div className="p-5">
              <div className="mb-5 flex gap-6">
                <div>
                  <p className="text-3xl font-semibold tabular-nums text-slate-900 dark:text-white">{s.streakDays}</p>
                  <p className="text-xs text-slate-500">{s.streakDays === 1 ? 'day in a row' : 'days in a row'}</p>
                </div>
                <div>
                  <p className="text-3xl font-semibold tabular-nums text-slate-900 dark:text-white">{s.bestStreak}</p>
                  <p className="text-xs text-slate-500">best ever</p>
                </div>
              </div>
              <ReadingDays days={s.recentDays} />
            </div>
          ) : (
            <Skeleton className="m-5 h-48" />
          )}
        </Card>

        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                <Award className="size-4 text-indigo-500" /> Badges
              </span>
            }
            description={s ? `${earned} of ${badges.length} earned` : undefined}
          />
          {s ? (
            <ul className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-3">
              {badges.map((b, i) => (
                <Reveal as="li" key={b.id} delay={i * 40}>
                  <div
                    className={cn(
                      'h-full rounded-xl border p-3 text-center transition',
                      b.earned
                        ? 'border-amber-200 bg-gradient-to-b from-amber-50 to-white dark:border-amber-500/30 dark:from-amber-500/10 dark:to-slate-900'
                        : 'border-slate-200 dark:border-slate-800',
                    )}
                  >
                    <div
                      className={cn(
                        'mx-auto flex size-11 items-center justify-center rounded-full',
                        b.earned ? 'bg-amber-400 text-white shadow-md shadow-amber-500/30' : 'bg-slate-100 text-slate-400 dark:bg-slate-800',
                      )}
                    >
                      {b.earned ? <Award className="size-5" /> : <Lock className="size-4" />}
                    </div>
                    <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">{b.title}</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">{b.description}</p>
                    {!b.earned && Number.isFinite(b.need) && b.need > 1 && (
                      <div className="mx-auto mt-2 h-1 max-w-20 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <div className="h-full rounded-full bg-indigo-500" style={{ width: `${(b.have / b.need) * 100}%` }} />
                      </div>
                    )}
                  </div>
                </Reveal>
              ))}
            </ul>
          ) : (
            <Skeleton className="m-5 h-48" />
          )}
        </Card>
      </div>

      <div className="mt-10 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="inline-flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white">
            <CalendarDays className="size-5 text-violet-500" /> Reading challenges
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">Read along with other members. Leaderboards show first names only.</p>
        </div>
        {isStaff && (
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4" /> New challenge
          </Button>
        )}
      </div>
      <div className="mt-4">
        {challenges.isLoading ? (
          <Skeleton className="h-48" />
        ) : list.length ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {list.map((c) => (
              <ChallengeCard key={c.id} c={c} staff={isStaff} onChange={replace} onRemove={() => remove(c)} />
            ))}
          </div>
        ) : (
          <Card>
            <EmptyState
              icon={<Trophy className="size-5" />}
              title="No challenges right now"
              description={isStaff ? 'Create one to get members reading together.' : 'When the library starts one, it shows up here.'}
            />
          </Card>
        )}
      </div>
      {isStaff && <NewChallenge open={creating} onClose={() => setCreating(false)} onCreated={(c) => qc.setQueryData<Challenge[]>(['challenges'], (old) => [c, ...(old ?? [])])} />}
    </>
  )
}
