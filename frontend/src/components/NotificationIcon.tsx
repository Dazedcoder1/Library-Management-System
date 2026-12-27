import { AlarmClock, BellRing, BookmarkCheck, BookmarkMinus, BookmarkPlus, BookmarkX, Hourglass, Info, Receipt } from 'lucide-react'
import type { NotificationType } from '../api/types'
import { cn } from '../lib/cn'

const map: Record<NotificationType, { icon: typeof Info; cls: string }> = {
  DUE_SOON: { icon: AlarmClock, cls: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300' },
  OVERDUE: { icon: BellRing, cls: 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300' },
  HOLD_PLACED: { icon: BookmarkPlus, cls: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300' },
  HOLD_REMINDER: { icon: Hourglass, cls: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300' },
  HOLD_CANCELLED: { icon: BookmarkMinus, cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
  HOLD_READY: { icon: BookmarkCheck, cls: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300' },
  HOLD_EXPIRED: { icon: BookmarkX, cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
  FINE: { icon: Receipt, cls: 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300' },
  INFO: { icon: Info, cls: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300' },
}

export function NotificationIcon({ type }: { type: NotificationType }) {
  const { icon: Icon, cls } = map[type] ?? map.INFO
  return (
    <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full', cls)}>
      <Icon className="size-4" />
    </span>
  )
}
