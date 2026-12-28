import { useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BellOff, CheckCheck, Megaphone } from 'lucide-react'
import { notificationsApi } from '../api/endpoints'
import type { AppNotification, NotificationCategory, StaffAlertType } from '../api/types'
import { ApiError, errorMessage } from '../api/client'
import { formatDateTime, formatRelative } from '../lib/format'
import { cn } from '../lib/cn'
import { useAuth } from '../hooks/auth'
import { useToast } from '../hooks/toast'
import { NotificationIcon } from '../components/NotificationIcon'
import { Modal } from '../components/Modal'
import { Pagination } from '../components/Pagination'
import { Button, Card, EmptyState, Field, Input, PageHeader, Skeleton, Textarea } from '../components/ui'

/** The kinds of staff alert, in the order the notification centre lists them. */
export const STAFF_CATEGORIES: { value: StaffAlertType; label: string }[] = [
  { value: 'STAFF_OVERDUE', label: 'Overdue books' },
  { value: 'STAFF_HOLD_REQUEST', label: 'Hold requests' },
  { value: 'STAFF_AWAITING', label: 'Awaiting collection' },
  { value: 'STAFF_EXPIRING', label: 'Expiring holds' },
  { value: 'STAFF_INVENTORY', label: 'Inventory problems' },
  { value: 'STAFF_DAMAGED', label: 'Damaged copies' },
  { value: 'STAFF_LOST', label: 'Lost copies' },
  { value: 'STAFF_PAYMENT', label: 'Payments' },
  { value: 'STAFF_ANNOUNCE', label: 'Announcements' },
]
const PAGE_SIZE = 20

export default function NotificationsPage() {
  const { isStaff, isAdmin } = useAuth()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const category = (
    isStaff && (params.get('category') === 'personal' || STAFF_CATEGORIES.some((c) => c.value === params.get('category'))) ? params.get('category') : ''
  ) as NotificationCategory | ''
  const unreadOnly = params.get('unread') === 'true'
  const [page, setPage] = useState(0)
  const [announcing, setAnnouncing] = useState(false)

  const update = (key: string, value: string | null) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
    setPage(0)
  }

  const list = useQuery({
    queryKey: ['notifications', 'history', category, unreadOnly, page],
    queryFn: () => notificationsApi.history({ category: category || undefined, unread: unreadOnly, page, size: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  })
  const counts = useQuery({ queryKey: ['notifications', 'counts'], queryFn: notificationsApi.counts })
  const markAll = useMutation({
    mutationFn: () => notificationsApi.markAllRead(category || undefined),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  })

  const open = async (n: AppNotification) => {
    if (!n.read) {
      await notificationsApi.markRead(n.id).catch(() => undefined)
      void qc.invalidateQueries({ queryKey: ['notifications'] })
    }
    if (n.link) navigate(n.link)
  }

  const byType = counts.data?.byType ?? {}
  const staffUnread = STAFF_CATEGORIES.reduce((sum, c) => sum + (byType[c.value] ?? 0), 0)
  const unreadHere = category === '' ? (counts.data?.unread ?? 0) : category === 'personal' ? (counts.data?.unread ?? 0) - staffUnread : (byType[category] ?? 0)
  const items = list.data?.content ?? []
  const label = category === '' ? '' : category === 'personal' ? 'For you' : STAFF_CATEGORIES.find((c) => c.value === category)!.label

  return (
    <>
      <PageHeader
        title="Notifications"
        description={
          isStaff
            ? 'Alerts about overdue books, holds, copies and payments, and your own account updates.'
            : 'Due dates, holds ready for pickup and account updates.'
        }
        actions={
          <>
            {isAdmin && (
              <Button size="sm" variant="outline" onClick={() => setAnnouncing(true)}>
                <Megaphone className="size-4" /> Message staff
              </Button>
            )}
            {unreadHere > 0 && (
              <Button size="sm" variant="outline" loading={markAll.isPending} onClick={() => markAll.mutate()}>
                <CheckCheck className="size-4" /> {category === '' ? 'Mark all read' : `Mark ${label.toLowerCase()} read`}
              </Button>
            )}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
        {isStaff && (
          <nav aria-label="Notification kinds" className="flex gap-1 overflow-x-auto lg:flex-col">
            <CategoryButton label="Everything" count={counts.data?.unread} active={category === ''} onClick={() => update('category', null)} />
            <CategoryButton
              label="For you"
              count={counts.data ? counts.data.unread - staffUnread : undefined}
              active={category === 'personal'}
              onClick={() => update('category', 'personal')}
            />
            {STAFF_CATEGORIES.map((c) => (
              <CategoryButton
                key={c.value}
                label={c.label}
                count={byType[c.value] ?? 0}
                active={category === c.value}
                onClick={() => update('category', c.value)}
              />
            ))}
          </nav>
        )}
        <div className={cn('min-w-0', !isStaff && 'lg:col-span-2')}>
          <label className="mb-3 inline-flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
            <input
              type="checkbox"
              className="size-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              checked={unreadOnly}
              onChange={(e) => update('unread', e.target.checked ? 'true' : null)}
            />
            Unread only
          </label>
          <Card>
            {list.isLoading && (
              <div className="space-y-3 p-5">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-14" />
                ))}
              </div>
            )}
            {list.isError && <EmptyState title="Couldn't load notifications" description={errorMessage(list.error)} />}
            {list.data && items.length === 0 && (
              <EmptyState
                icon={<BellOff className="size-5" />}
                title={unreadOnly ? 'Nothing unread' : category ? `No ${label.toLowerCase()} notifications` : 'No notifications yet'}
                description="We'll let you know when something needs your attention."
              />
            )}
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => open(n)}
                    className={cn(
                      'flex w-full gap-4 px-5 py-4 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/40',
                      !n.read && 'bg-indigo-50/40 dark:bg-indigo-500/5',
                    )}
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
          {list.data && <Pagination page={page} totalPages={list.data.totalPages} totalElements={list.data.totalElements} onChange={setPage} />}
        </div>
      </div>
      {isAdmin && <AnnounceDialog open={announcing} onClose={() => setAnnouncing(false)} />}
    </>
  )
}

function CategoryButton({ label, count, active, onClick }: { label: string; count?: number; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-current={active ? 'true' : undefined}
      onClick={onClick}
      className={cn(
        'flex shrink-0 items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition whitespace-nowrap',
        active
          ? 'bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300'
          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800',
      )}
    >
      {label}
      {count !== undefined && count > 0 && (
        <span className="rounded-full bg-indigo-600 px-1.5 text-[11px] font-medium text-white" aria-label={`${count} unread`}>
          {count}
        </span>
      )}
    </button>
  )
}

function AnnounceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const send = useMutation({
    mutationFn: () => notificationsApi.announce({ title, message }),
    onSuccess: (r) => {
      toast.success(`Sent to ${r.sent} staff ${r.sent === 1 ? 'member' : 'members'}`)
      void qc.invalidateQueries({ queryKey: ['notifications'] })
      setTitle('')
      setMessage('')
      setErrors({})
      onClose()
    },
    onError: (e) => {
      if (e instanceof ApiError && e.fieldErrors) setErrors(e.fieldErrors)
      else toast.error(e)
    },
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    send.mutate()
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Message all staff"
      description="Every librarian and admin sees this in their notifications."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="announce-form" loading={send.isPending}>
            Send
          </Button>
        </>
      }
    >
      <form id="announce-form" onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Title" error={errors.title}>
          {(id) => <Input id={id} value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />}
        </Field>
        <Field label="Message" error={errors.message}>
          {(id) => <Textarea id={id} rows={4} value={message} maxLength={500} onChange={(e) => setMessage(e.target.value)} />}
        </Field>
      </form>
    </Modal>
  )
}
