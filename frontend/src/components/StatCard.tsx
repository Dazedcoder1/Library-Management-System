import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '../lib/cn'
import { CountUp } from './CountUp'

interface StatCardProps {
  label: string
  value: ReactNode
  icon: ReactNode
  hint?: ReactNode
  tone?: 'indigo' | 'green' | 'amber' | 'red' | 'blue' | 'violet'
  to?: string
}

const toneClasses = {
  indigo: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300',
  green: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300',
  amber: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300',
  red: 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300',
  blue: 'bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-300',
  violet: 'bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300',
}

export function StatCard({ label, value, icon, hint, tone = 'indigo', to }: StatCardProps) {
  const body = (
    <div
      className={cn(
        'spotlight group/stat flex h-full flex-col items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition duration-300 sm:flex-row sm:gap-4 hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800 dark:bg-slate-900',
        to && 'hover:border-indigo-300 dark:hover:border-indigo-500/50',
        !to && 'tile-in',
      )}
    >
      <div className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg transition-transform duration-300 group-hover/stat:-rotate-6 group-hover/stat:scale-110', toneClasses[tone])}>{icon}</div>
      <div className="w-full min-w-0">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
        <p className="mt-1 break-words text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          <CountUp value={value} />
        </p>
        {hint && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
      </div>
    </div>
  )
  return to ? (
    <Link to={to} className="tile-in block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
      {body}
    </Link>
  ) : (
    body
  )
}
