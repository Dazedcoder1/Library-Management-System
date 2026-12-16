import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { AlarmClock, ArrowLeftRight, BookCopy, BookMarked, Library, Plus, Receipt, TriangleAlert, Users } from 'lucide-react'
import { dashboardApi } from '../api/endpoints'
import { errorMessage } from '../api/client'
import { useAuth } from '../hooks/auth'
import { useMoney, useSettings } from '../hooks/settings'
import { useTheme } from '../hooks/theme'
import { formatRelative } from '../lib/format'
import { BookCover } from '../components/BookCover'
import { StatCard } from '../components/StatCard'
import { Avatar } from '../components/Avatar'
import { Button, Card, CardHeader, EmptyState, PageHeader, Skeleton } from '../components/ui'

function greeting(): string {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

export default function DashboardPage() {
  const { user } = useAuth()
  const { libraryName } = useSettings()
  const money = useMoney()
  const { resolved } = useTheme()
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: dashboardApi.get, refetchInterval: 120_000 })

  const grid = resolved === 'dark' ? '#33302c' : '#e7e2d9'
  const axis = resolved === 'dark' ? '#a49c8f' : '#787064'
  const tooltipStyle = {
    backgroundColor: resolved === 'dark' ? '#24221f' : '#ffffff',
    border: `1px solid ${resolved === 'dark' ? '#33302c' : '#e7e2d9'}`,
    borderRadius: 12,
    fontSize: 12,
  }

  const actions = (
    <>
      <Link to="/circulation">
        <Button size="sm">
          <ArrowLeftRight className="size-4" /> Circulation desk
        </Button>
      </Link>
      <Link to="/books/new">
        <Button size="sm" variant="outline">
          <Plus className="size-4" /> Add book
        </Button>
      </Link>
    </>
  )

  if (dash.isError) {
    return (
      <>
        <PageHeader title="Dashboard" actions={actions} />
        <Card>
          <EmptyState title="Couldn't load the dashboard" description={errorMessage(dash.error)} action={<Button onClick={() => dash.refetch()}>Try again</Button>} />
        </Card>
      </>
    )
  }

  const d = dash.data
  const t = d?.totals
  const loansData = (d?.loansByDay ?? []).map((x) => ({
    ...x,
    label: new Date(`${x.date}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
  }))
  const genreData = [...(d?.genreBreakdown ?? [])].sort((a, b) => b.count - a.count).slice(0, 8)

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${user?.fullName.split(' ')[0] ?? ''}`}
        description={`Here's what's happening at ${libraryName} today.`}
        actions={actions}
      />

      {!t ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard label="Titles" value={t.titles.toLocaleString()} hint={`${t.copies} copies · ${t.availableCopies} on shelf`} icon={<Library className="size-5" />} to="/catalogue" />
          <StatCard label="Members" value={t.members.toLocaleString()} icon={<Users className="size-5" />} tone="violet" to="/members" />
          <StatCard label="On loan" value={t.activeLoans} hint={`${t.dueToday} due today`} icon={<BookCopy className="size-5" />} tone="blue" to="/circulation" />
          <StatCard
            label="Overdue"
            value={t.overdueLoans}
            icon={<TriangleAlert className="size-5" />}
            tone={t.overdueLoans > 0 ? 'red' : 'green'}
            to="/circulation?tab=OVERDUE"
          />
          <StatCard label="Holds waiting" value={t.holdsWaiting} icon={<BookMarked className="size-5" />} tone="amber" to="/holds" />
          <StatCard label="Ready for pickup" value={t.holdsReady} icon={<AlarmClock className="size-5" />} tone="green" to="/holds" />
          <StatCard label="Unpaid fines" value={money(t.outstandingFines)} icon={<Receipt className="size-5" />} tone="red" to="/fines" />
          <StatCard label="Due today" value={t.dueToday} icon={<AlarmClock className="size-5" />} tone="indigo" to="/circulation" />
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Circulation, last 30 days" description="Checkouts and returns per day" />
          <div className="h-72 px-2 py-4">
            {!d ? (
              <Skeleton className="mx-3 h-full" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={loansData} margin={{ top: 5, right: 16, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gOut" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#c0222a" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#c0222a" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gIn" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#3d8456" stopOpacity={0.3} />
                      <stop offset="100%" stopColor="#3d8456" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={grid} vertical={false} />
                  <XAxis dataKey="label" stroke={axis} fontSize={11} tickLine={false} axisLine={false} minTickGap={24} />
                  <YAxis stroke={axis} fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  <Area type="monotone" dataKey="checkouts" name="Checkouts" stroke="#c0222a" strokeWidth={2} fill="url(#gOut)" />
                  <Area type="monotone" dataKey="returns" name="Returns" stroke="#3d8456" strokeWidth={2} fill="url(#gIn)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Collection by genre" description="Titles per genre" />
          <div className="h-72 px-2 py-4">
            {!d ? (
              <Skeleton className="mx-3 h-full" />
            ) : genreData.length === 0 ? (
              <EmptyState title="No books yet" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={genreData} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }}>
                  <CartesianGrid stroke={grid} horizontal={false} />
                  <XAxis type="number" stroke={axis} fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                  <YAxis type="category" dataKey="genre" stroke={axis} fontSize={11} tickLine={false} axisLine={false} width={100} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: resolved === 'dark' ? '#33302c' : '#f3f0ea' }} />
                  <Bar dataKey="count" name="Titles" fill="#8c3a66" radius={[0, 6, 6, 0]} barSize={14} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Most borrowed" description="Last 90 days" />
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {!d &&
              Array.from({ length: 4 }).map((_, i) => (
                <li key={i} className="px-5 py-3">
                  <Skeleton className="h-10" />
                </li>
              ))}
            {d?.popularBooks.length === 0 && <EmptyState title="No loans yet" description="Popular titles show up here once members start borrowing." />}
            {d?.popularBooks.map((b, i) => (
              <li key={b.bookId}>
                <Link to={`/books/${b.bookId}`} className="flex items-center gap-4 px-5 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <span className="w-4 text-sm font-semibold text-slate-400">{i + 1}</span>
                  <span className="w-9 shrink-0">
                    <BookCover title={b.title} coverUrl={b.coverUrl} size="sm" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900 dark:text-slate-100">{b.title}</span>
                    <span className="block truncate text-xs text-slate-500">{b.authors}</span>
                  </span>
                  <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    {b.loans} <span className="text-xs font-normal text-slate-400">loans</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader title="Recent activity" />
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {!d &&
              Array.from({ length: 5 }).map((_, i) => (
                <li key={i} className="px-5 py-3">
                  <Skeleton className="h-8" />
                </li>
              ))}
            {d?.recentActivity.length === 0 && <EmptyState title="Nothing yet" />}
            {d?.recentActivity.map((a) => (
              <li key={a.id} className="flex gap-3 px-5 py-3">
                <Avatar name={a.actorName} className="size-8" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-slate-700 dark:text-slate-300">
                    <span className="font-medium text-slate-900 dark:text-white">{a.actorName}</span> {a.details}
                  </p>
                  <p className="text-xs text-slate-400">{formatRelative(a.createdAt)}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  )
}
