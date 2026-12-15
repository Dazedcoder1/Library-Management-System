import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Flame, Target } from 'lucide-react'
import { readingApi } from '../api/endpoints'
import { useToast } from '../hooks/toast'
import { Button, Card, Input, Skeleton } from './ui'

function GoalRing({ done, goal }: { done: number; goal: number | null }) {
  const pct = goal ? Math.min(1, done / goal) : 0
  const r = 52
  const c = 2 * Math.PI * r
  return (
    <svg viewBox="0 0 120 120" className="size-32 -rotate-90" aria-hidden>
      <circle cx="60" cy="60" r={r} className="fill-none stroke-slate-200 dark:stroke-slate-800" strokeWidth="10" />
      <circle
        cx="60"
        cy="60"
        r={r}
        className="fill-none stroke-indigo-500 transition-[stroke-dashoffset] duration-1000 ease-out"
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - pct)}
      />
    </svg>
  )
}

export function GoalCard({ hideLink = false }: { hideLink?: boolean }) {
  const toast = useToast()
  const qc = useQueryClient()
  const stats = useQuery({ queryKey: ['my-stats'], queryFn: readingApi.stats })
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const s = stats.data
  const year = new Date().getFullYear()

  const save = async (e: FormEvent) => {
    e.preventDefault()
    const n = Number(value)
    if (!Number.isInteger(n) || n < 1 || n > 1000) {
      toast.error('Pick a number from 1 to 1000')
      return
    }
    setBusy(true)
    try {
      qc.setQueryData(['my-stats'], await readingApi.setGoal(n))
      setEditing(false)
      toast.success(`Goal set: ${n} books in ${year}`)
    } catch (err) {
      toast.error(err)
    } finally {
      setBusy(false)
    }
  }

  if (!s) return <Skeleton className="h-44" />
  const left = s.readingGoal ? Math.max(0, s.readingGoal - s.finishedThisYear) : 0

  return (
    <Card className="animate-fade-up overflow-hidden">
      <div className="flex flex-col items-center gap-6 p-6 sm:flex-row">
        <div className="relative">
          <GoalRing done={s.finishedThisYear} goal={s.readingGoal} />
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">{s.finishedThisYear}</span>
            <span className="text-[11px] text-slate-500">{s.readingGoal ? `of ${s.readingGoal}` : 'this year'}</span>
          </div>
        </div>
        <div className="min-w-0 flex-1 text-center sm:text-left">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-300">
            <Target className="size-3.5" /> {year} reading goal
          </p>
          {editing ? (
            <form onSubmit={save} className="mt-3 flex max-w-xs gap-2">
              <Input
                type="number"
                min={1}
                max={1000}
                autoFocus
                value={value}
                onChange={(e) => setValue(e.target.value)}
                aria-label="Books to finish this year"
              />
              <Button type="submit" loading={busy}>
                Save
              </Button>
            </form>
          ) : (
            <>
              <p className="mt-2 text-lg font-semibold text-slate-900 dark:text-white">
                {s.readingGoal
                  ? left === 0
                    ? 'You reached your goal. Well done!'
                    : `${left} more ${left === 1 ? 'book' : 'books'} to reach your goal`
                  : 'Set a goal for the year'}
              </p>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                {s.finishedTotal} finished in all · {s.inProgress} in progress · {s.saved} saved
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setValue(String(s.readingGoal ?? 12))
                    setEditing(true)
                  }}
                >
                  {s.readingGoal ? 'Change goal' : 'Set a goal'}
                </Button>
                {s.streakDays > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                    <Flame className="size-3.5" /> {s.streakDays}-day streak
                  </span>
                )}
                {!hideLink && (
                  <Link to="/goals" className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-300">
                    Streaks, badges and challenges
                  </Link>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </Card>
  )
}
