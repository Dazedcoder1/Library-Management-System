import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BellOff, CheckCheck } from 'lucide-react'
import { notificationsApi } from '../api/endpoints'
import type { AppNotification } from '../api/types'
import { errorMessage } from '../api/client'
import { formatDateTime, formatRelative } from '../lib/format'
import { cn } from '../lib/cn'
import { NotificationIcon } from '../components/NotificationIcon'
import { Button, Card, EmptyState, PageHeader, Skeleton } from '../components/ui'

export default function NotificationsPage() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const list = useQuery({ queryKey: ['notifications', 'list'], queryFn: notificationsApi.list })
  const markAll = useMutation({
    mutationFn: notificationsApi.markAllRead,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  })

  const open = async (n: AppNotification) => {
    if (!n.read) {
      await notificationsApi.markRead(n.id).catch(() => undefined)
      void qc.invalidateQueries({ queryKey: ['notifications'] })
    }
    if (n.link) navigate(n.link)
  }

  const unread = list.data?.filter((n) => !n.read).length ?? 0

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Due dates, holds ready for pickup and account updates."
        actions={
          unread > 0 && (
            <Button size="sm" variant="outline" loading={markAll.isPending} onClick={() => markAll.mutate()}>
              <CheckCheck className="size-4" /> Mark all read
            </Button>
          )
        }
      />
      <Card>
        {list.isLoading && (
          <div className="space-y-3 p-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-14" />
            ))}
          </div>
        )}
        {list.isError && <EmptyState title="Couldn't load notifications" description={errorMessage(list.error)} />}
        {list.data?.length === 0 && <EmptyState icon={<BellOff className="size-5" />} title="No notifications yet" description="We'll let you know when something needs your attention." />}
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {list.data?.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => open(n)}
                className={cn('flex w-full gap-4 px-5 py-4 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/40', !n.read && 'bg-indigo-50/40 dark:bg-indigo-500/5')}
              >
                <NotificationIcon type={n.type} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-medium text-slate-900 dark:text-white">{n.title}</p>
                    <time dateTime={n.createdAt} title={formatDateTime(n.createdAt)} className="shrink-0 text-xs text-slate-400">
                      {formatRelative(n.createdAt)}
                    </time>
                  </div>
                  <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{n.message}</p>
                </div>
                {!n.read && <span className="mt-2 size-2 shrink-0 rounded-full bg-indigo-500" aria-label="Unread" />}
              </button>
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
}
