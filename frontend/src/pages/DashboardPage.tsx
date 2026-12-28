import { usePreferences } from '../hooks/preferences'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  AlarmClock,
  ArrowDownToLine,
  ArrowUpFromLine,
  BookCopy,
  BookMarked,
  BookPlus,
  CopyPlus,
  Library,
  ListChecks,
  PackageCheck,
  Receipt,
  TriangleAlert,
  UserSearch,
  Users,
} from 'lucide-react'
import { booksApi, dashboardApi } from '../api/endpoints'
import { errorMessage } from '../api/client'
import type { ActivityCategory, ActivityEntry, CopyStatus, DashboardAnalytics } from '../api/types'
import { useAuth } from '../hooks/auth'
import { useMoney, useSettings } from '../hooks/settings'
import { useTheme } from '../hooks/theme'
import { formatDateTime, formatRelative } from '../lib/format'
import { RANGE_PRESETS, dayLabel, monthLabel, presetRange, rangeProblem, type RangePreset } from '../lib/dateRange'
import { cn } from '../lib/cn'
import { BookCover } from '../components/BookCover'
import { StatCard } from '../components/StatCard'
import { Avatar } from '../components/Avatar'
import { AddCopyModal } from '../components/dashboard/AddCopyModal'
import { ChartFigure } from '../components/dashboard/ChartFigure'
import { Button, Card, CardHeader, EmptyState, Field, Input, PageHeader, Select, Skeleton, Tabs } from '../components/ui'

function greeting(): string {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

const COLORS = { out: '#c0222a', back: '#3d8456', plum: '#8c3a66', amber: '#b7791f' }

const STATUS_LABEL: Record<CopyStatus, string> = {
  AVAILABLE: 'On the shelf',
  ON_LOAN: 'On loan',
  ON_HOLD_SHELF: 'Held for pickup',
  DAMAGED: 'Damaged',
  LOST: 'Lost',
  WITHDRAWN: 'Withdrawn',
}
const STATUS_COLOR: Record<CopyStatus, string> = {
  AVAILABLE: COLORS.back,
  ON_LOAN: COLORS.out,
  ON_HOLD_SHELF: COLORS.plum,
  DAMAGED: COLORS.amber,
  LOST: '#787064',
  WITHDRAWN: '#bdb5a8',
}

const ACTIVITY_TABS: { value: ActivityCategory; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'circulation', label: 'Loans' },
  { value: 'reservations', label: 'Reservations' },
  { value: 'members', label: 'Members' },
  { value: 'fines', label: 'Fines' },
  { value: 'inventory', label: 'Inventory' },
]

function QuickAction({ icon, label, to, onClick }: { icon: ReactNode; label: string; to?: string; onClick?: () => void }) {
  const cls =
    'tile-in flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-sm font-medium text-slate-800 shadow-xs transition hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-indigo-500/50'
  const inner = (
    <>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300">{icon}</span>
      {label}
    </>
  )
  return to ? (
    <Link to={to} className={cls}>
      {inner}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {inner}
    </button>
  )
}

function Summary({ label, value }: { label: string; value: number | undefined }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
      <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
      <p className="mt-0.5 text-xl font-semibold tabular-nums text-slate-900 dark:text-white">{value === undefined ? '–' : value.toLocaleString()}</p>
    </div>
  )
}

function entityLink(a: ActivityEntry): string | null {
  if (a.entityId == null) return null
  if (a.entityType === 'BOOK') return `/books/${a.entityId}`
  if (a.entityType === 'MEMBER') return `/members/${a.entityId}`
  return null
}

export default function DashboardPage() {
  const { user } = useAuth()
  const { libraryName } = useSettings()
  const money = useMoney()
  const { resolved } = useTheme()
  const [adding, setAdding] = useState(false)
  const { prefs, loaded: prefsLoaded } = usePreferences()
  const [preset, setPreset] = useState<RangePreset>(prefs.dashboardRange)
  const [custom, setCustom] = useState(() => presetRange(30))
  const [presetTouched, setPresetTouched] = useState(false)
  // Starts from the range in the staff member's preferences, once they have loaded, unless they already picked one.
  useEffect(() => {
    if (prefsLoaded && !presetTouched) setPreset(prefs.dashboardRange)
  }, [prefsLoaded, prefs.dashboardRange, presetTouched])
  const choosePreset = (v: RangePreset) => {
    setPresetTouched(true)
    setPreset(v)
  }
  const [genre, setGenre] = useState('')
  const [category, setCategory] = useState<ActivityCategory>('all')

  const dash = useQuery({ queryKey: ['dashboard'], queryFn: dashboardApi.get, refetchInterval: 120_000 })
  const genres = useQuery({ queryKey: ['genres'], queryFn: booksApi.genres, staleTime: 300_000 })

  const problem = preset === 'custom' ? rangeProblem(custom.from, custom.to) : null
  const range = preset === 'custom' ? custom : presetRange(Number(preset))
  const analytics = useQuery({
    queryKey: ['dashboard', 'analytics', range.from, range.to, genre],
    queryFn: () => dashboardApi.analytics({ from: range.from, to: range.to, genre: genre || undefined }),
    enabled: !problem,
    placeholderData: keepPreviousData,
  })
  const activity = useQuery({
    queryKey: ['dashboard', 'activity', category],
    queryFn: () => dashboardApi.activity(category),
    refetchInterval: 120_000,
  })

  const grid = resolved === 'dark' ? '#33302c' : '#e7e2d9'
  const axis = resolved === 'dark' ? '#a49c8f' : '#787064'
  const tooltipStyle = {
    backgroundColor: resolved === 'dark' ? '#24221f' : '#ffffff',
    border: `1px solid ${grid}`,
    borderRadius: 12,
    fontSize: 12,
  }

  const a: DashboardAnalytics | undefined = analytics.data
  const days = useMemo(() => (a?.days ?? []).map((d) => ({ ...d, label: dayLabel(d.date) })), [a])
  const months = useMemo(() => (a?.months ?? []).map((m) => ({ ...m, label: monthLabel(m.month) })), [a])
  const genreRows = useMemo(() => [...(a?.genres ?? [])].sort((x, y) => y.titles - x.titles || x.genre.localeCompare(y.genre)).slice(0, 8), [a])
  const loading = !a && !analytics.isError && !problem
  const rangeText = a ? `${dayLabel(a.from)} to ${dayLabel(a.to)}${a.genre ? `, ${a.genre} only` : ''}` : ''
  const inventoryTotal = (a?.inventory ?? []).reduce((s, x) => s + x.count, 0)

  if (dash.isError) {
    return (
      <>
        <PageHeader title="Overview" />
        <Card>
          <EmptyState title="Couldn't load the dashboard" description={errorMessage(dash.error)} action={<Button onClick={() => dash.refetch()}>Try again</Button>} />
        </Card>
      </>
    )
  }

  const t = dash.data?.totals

  return (
    <>
      <PageHeader title={`${greeting()}, ${user?.fullName.split(' ')[0] ?? ''}`} description={`Here's what's happening at ${libraryName} today.`} />

      <section aria-labelledby="quick-actions">
        <h2 id="quick-actions" className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
          Quick actions
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
          <QuickAction icon={<ArrowUpFromLine className="size-4" />} label="Issue a book" to="/circulation?focus=checkout" />
          <QuickAction icon={<ArrowDownToLine className="size-4" />} label="Return a book" to="/circulation?focus=return" />
          <QuickAction icon={<BookPlus className="size-4" />} label="Register a book" to="/books/new" />
          <QuickAction icon={<CopyPlus className="size-4" />} label="Add a physical copy" onClick={() => setAdding(true)} />
          <QuickAction icon={<UserSearch className="size-4" />} label="Find a member" to="/members?focus=search" />
          <QuickAction icon={<TriangleAlert className="size-4" />} label="View overdue loans" to="/circulation?tab=OVERDUE" />
          <QuickAction icon={<ListChecks className="size-4" />} label="Manage reservations" to="/holds" />
        </div>
      </section>

      <section aria-labelledby="kpis" className="mt-8">
        <h2 id="kpis" className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
          Right now
        </h2>
        {!t ? (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            {Array.from({ length: 10 }).map((_, i) => (
              <Skeleton key={i} className="h-28" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            <StatCard label="Titles" value={t.titles.toLocaleString()} hint="Books in the catalogue, one per edition" icon={<Library className="size-5" />} to="/catalogue" />
            <StatCard label="Physical copies" value={t.copies.toLocaleString()} hint="Copies you hold, not counting lost or withdrawn" icon={<BookCopy className="size-5" />} tone="violet" to="/catalogue" />
            <StatCard label="Available copies" value={t.availableCopies.toLocaleString()} hint="On the shelf and ready to lend" icon={<PackageCheck className="size-5" />} tone="green" to="/catalogue?available=true" />
            <StatCard label="Titles on loan" value={t.titlesOnLoan.toLocaleString()} hint="Titles with at least one copy out" icon={<BookMarked className="size-5" />} tone="blue" to="/circulation" />
            <StatCard label="Active loans" value={t.activeLoans.toLocaleString()} hint={`Copies out with members, ${t.dueToday} due today`} icon={<ArrowUpFromLine className="size-5" />} tone="blue" to="/circulation" />
            <StatCard
              label="Overdue loans"
              value={t.overdueLoans.toLocaleString()}
              hint="Active loans past their due date"
              icon={<TriangleAlert className="size-5" />}
              tone={t.overdueLoans > 0 ? 'red' : 'green'}
              to="/circulation?tab=OVERDUE"
            />
            <StatCard label="Pending reservations" value={t.holdsWaiting.toLocaleString()} hint="Members waiting for a copy" icon={<ListChecks className="size-5" />} tone="amber" to="/holds" />
            <StatCard label="Ready for pickup" value={t.holdsReady.toLocaleString()} hint="Reserved copies held at the desk" icon={<AlarmClock className="size-5" />} tone="green" to="/holds" />
            <StatCard label="Registered members" value={t.members.toLocaleString()} hint="Member accounts, staff not counted" icon={<Users className="size-5" />} tone="violet" to="/members" />
            <StatCard label="Outstanding fines" value={money(t.outstandingFines)} hint="Unpaid fines across all members" icon={<Receipt className="size-5" />} tone="red" to="/fines" />
          </div>
        )}
      </section>

      <section aria-labelledby="analytics" className="mt-10">
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 id="analytics" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Analytics
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400" aria-live="polite">
              {problem ?? (rangeText || 'Loading…')}
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <Tabs value={preset} onChange={choosePreset} items={RANGE_PRESETS} />
            <Field label="Genre" className="w-44">
              {(id) => (
                <Select id={id} value={genre} onChange={(e) => setGenre(e.target.value)}>
                  <option value="">All genres</option>
                  {(genres.data ?? []).map((g) => (
                    <option key={g.genre} value={g.genre}>
                      {g.genre}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        </div>
        {preset === 'custom' && (
          <div className="mb-4 flex flex-wrap gap-3">
            <Field label="From" className="w-44">
              {(id) => <Input id={id} type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} />}
            </Field>
            <Field label="To" className="w-44">
              {(id) => <Input id={id} type="date" value={custom.to} min={custom.from} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />}
            </Field>
          </div>
        )}

        {analytics.isError && !problem ? (
          <Card>
            <EmptyState title="Couldn't load the charts" description={errorMessage(analytics.error)} action={<Button onClick={() => analytics.refetch()}>Try again</Button>} />
          </Card>
        ) : (
          <>
            <div className={cn('grid grid-cols-2 gap-3 lg:grid-cols-4', analytics.isFetching && a && 'opacity-60 transition-opacity')}>
              <Summary label="Checkouts" value={a?.summary.checkouts} />
              <Summary label="Returns" value={a?.summary.returns} />
              <Summary label="Reservations placed" value={a?.summary.holdsPlaced} />
              <Summary label="New members" value={a?.summary.newMembers} />
            </div>

            <div className="mt-4 grid grid-cols-1 gap-6 xl:grid-cols-3">
              <ChartFigure
                className="xl:col-span-2"
                title="Daily checkouts and returns"
                description="Loans started and copies brought back each day"
                loading={loading}
                empty={days.every((d) => d.checkouts === 0 && d.returns === 0)}
                emptyText="No checkouts or returns in this range."
                table={{ columns: ['Day', 'Checkouts', 'Returns'], rows: days.map((d) => [d.label, d.checkouts, d.returns]) }}
                height="h-72"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={days} margin={{ top: 5, right: 16, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="gOut" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={COLORS.out} stopOpacity={0.35} />
                        <stop offset="100%" stopColor={COLORS.out} stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="gIn" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={COLORS.back} stopOpacity={0.3} />
                        <stop offset="100%" stopColor={COLORS.back} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke={grid} vertical={false} />
                    <XAxis dataKey="label" stroke={axis} fontSize={11} tickLine={false} axisLine={false} minTickGap={24} />
                    <YAxis stroke={axis} fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                    <Area type="monotone" dataKey="checkouts" name="Checkouts" stroke={COLORS.out} strokeWidth={2} fill="url(#gOut)" />
                    <Area type="monotone" dataKey="returns" name="Returns" stroke={COLORS.back} strokeWidth={2} fill="url(#gIn)" />
                  </AreaChart>
                </ResponsiveContainer>
              </ChartFigure>

              <ChartFigure
                title="Inventory availability"
                description={`Where all ${inventoryTotal.toLocaleString()} copies are now`}
                loading={loading}
                empty={inventoryTotal === 0}
                emptyText="No copies yet."
                table={{ columns: ['Status', 'Copies'], rows: (a?.inventory ?? []).map((s) => [STATUS_LABEL[s.status], s.count]) }}
                height="h-72"
              >
                <div className="flex h-full flex-col justify-center gap-5 px-3">
                  <div className="flex h-4 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    {(a?.inventory ?? []).map((s) =>
                      s.count > 0 ? <span key={s.status} style={{ width: `${(s.count / inventoryTotal) * 100}%`, backgroundColor: STATUS_COLOR[s.status] }} /> : null,
                    )}
                  </div>
                  <ul className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                    {(a?.inventory ?? []).map((s) => (
                      <li key={s.status} className="flex items-center gap-2">
                        <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: STATUS_COLOR[s.status] }} />
                        <span className="flex-1 text-slate-600 dark:text-slate-300">{STATUS_LABEL[s.status]}</span>
                        <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{s.count.toLocaleString()}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </ChartFigure>

              <ChartFigure
                title="Overdue loans"
                description="Loans past due at the end of each day"
                loading={loading}
                empty={days.length === 0}
                table={{ columns: ['Day', 'Overdue loans'], rows: days.map((d) => [d.label, d.overdue]) }}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={days} margin={{ top: 5, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid stroke={grid} vertical={false} />
                    <XAxis dataKey="label" stroke={axis} fontSize={11} tickLine={false} axisLine={false} minTickGap={24} />
                    <YAxis stroke={axis} fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Line type="monotone" dataKey="overdue" name="Overdue" stroke={COLORS.out} strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </ChartFigure>

              <ChartFigure
                title="Reservations placed"
                description="New holds each day"
                loading={loading}
                empty={days.every((d) => d.holdsPlaced === 0)}
                emptyText="No reservations in this range."
                table={{ columns: ['Day', 'Reservations'], rows: days.map((d) => [d.label, d.holdsPlaced]) }}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={days} margin={{ top: 5, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid stroke={grid} vertical={false} />
                    <XAxis dataKey="label" stroke={axis} fontSize={11} tickLine={false} axisLine={false} minTickGap={24} />
                    <YAxis stroke={axis} fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: grid }} />
                    <Bar dataKey="holdsPlaced" name="Reservations" fill={COLORS.amber} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartFigure>

              <ChartFigure
                title="Monthly circulation"
                description={`The 12 months up to ${a ? monthLabel(a.to.slice(0, 7)) : 'the end date'}`}
                loading={loading}
                empty={months.every((m) => m.checkouts === 0 && m.returns === 0)}
                emptyText="No loans in these months."
                table={{ columns: ['Month', 'Checkouts', 'Returns'], rows: months.map((m) => [m.label, m.checkouts, m.returns]) }}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={months} margin={{ top: 5, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid stroke={grid} vertical={false} />
                    <XAxis dataKey="label" stroke={axis} fontSize={11} tickLine={false} axisLine={false} minTickGap={16} />
                    <YAxis stroke={axis} fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: grid }} />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="checkouts" name="Checkouts" fill={COLORS.out} radius={[4, 4, 0, 0]} />
                    <Bar dataKey="returns" name="Returns" fill={COLORS.back} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartFigure>

              <ChartFigure
                title="Genres"
                description="Titles per genre, and checkouts in this range"
                loading={loading}
                empty={genreRows.length === 0}
                emptyText="No genres set on any book."
                table={{ columns: ['Genre', 'Titles', 'Checkouts'], rows: genreRows.map((g) => [g.genre, g.titles, g.checkouts]) }}
                height="h-80"
                className="xl:col-span-3"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={genreRows} margin={{ top: 5, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid stroke={grid} vertical={false} />
                    <XAxis dataKey="genre" stroke={axis} fontSize={11} tickLine={false} axisLine={false} interval={0} />
                    <YAxis yAxisId="t" stroke={axis} fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                    <YAxis yAxisId="c" orientation="right" stroke={axis} fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: grid }} />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                    <Bar yAxisId="t" dataKey="titles" name="Titles (left scale)" fill={COLORS.plum} radius={[4, 4, 0, 0]} />
                    <Bar yAxisId="c" dataKey="checkouts" name="Checkouts (right scale)" fill={COLORS.out} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartFigure>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
              <Card>
                <CardHeader title="Popular books" description="Most checked out in this range" />
                <RankedList
                  loading={loading}
                  emptyText="No checkouts in this range."
                  items={(a?.popularBooks ?? []).map((b) => ({
                    key: b.bookId,
                    to: `/books/${b.bookId}`,
                    cover: <BookCover title={b.title} coverUrl={b.coverUrl} size="sm" />,
                    title: b.title,
                    sub: b.authors,
                    value: b.loans,
                    unit: b.loans === 1 ? 'loan' : 'loans',
                  }))}
                />
              </Card>
              <Card>
                <CardHeader title="Most active members" description="Most checkouts in this range" />
                <RankedList
                  loading={loading}
                  emptyText="No checkouts in this range."
                  items={(a?.activeMembers ?? []).map((m) => ({
                    key: m.memberId,
                    to: `/members/${m.memberId}`,
                    cover: <Avatar name={m.name} className="size-8" />,
                    title: m.name,
                    value: m.loans,
                    unit: m.loans === 1 ? 'loan' : 'loans',
                  }))}
                />
              </Card>
              <Card>
                <CardHeader title="Reservation demand" description="Titles with the most members waiting" />
                <RankedList
                  loading={loading}
                  emptyText="Nobody is waiting for a book."
                  items={(a?.holdDemand ?? []).map((h) => ({
                    key: h.bookId,
                    to: `/books/${h.bookId}`,
                    cover: <BookCover title={h.title} coverUrl={h.coverUrl} size="sm" />,
                    title: h.title,
                    sub: h.availableCopies === 0 ? 'No copy on the shelf' : `${h.availableCopies} on the shelf`,
                    value: h.waiting,
                    unit: 'waiting',
                  }))}
                />
              </Card>
            </div>
          </>
        )}
      </section>

      <section aria-labelledby="activity" className="mt-10">
        <Card>
          <CardHeader title={<span id="activity">Recent activity</span>} description="What staff and members did, newest first" />
          <div className="border-b border-slate-100 px-5 py-3 dark:border-slate-800">
            <Tabs value={category} onChange={setCategory} items={ACTIVITY_TABS} />
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800" aria-busy={activity.isLoading}>
            {activity.isLoading &&
              Array.from({ length: 5 }).map((_, i) => (
                <li key={i} className="px-5 py-3">
                  <Skeleton className="h-8" />
                </li>
              ))}
            {activity.isError && (
              <li>
                <EmptyState title="Couldn't load activity" description={errorMessage(activity.error)} action={<Button onClick={() => activity.refetch()}>Try again</Button>} />
              </li>
            )}
            {activity.data?.length === 0 && (
              <li>
                <EmptyState title="Nothing here yet" />
              </li>
            )}
            {activity.data?.map((e) => {
              const to = entityLink(e)
              return (
                <li key={e.id} className="flex gap-3 px-5 py-3">
                  <Avatar name={e.actorName} className="size-8" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-slate-700 dark:text-slate-300">
                      <span className="font-medium text-slate-900 dark:text-white">{e.actorName}</span>{' '}
                      {to ? (
                        <Link to={to} className="hover:text-indigo-600 hover:underline dark:hover:text-indigo-300">
                          {e.details}
                        </Link>
                      ) : (
                        e.details
                      )}
                    </p>
                    <time dateTime={e.createdAt} title={formatDateTime(e.createdAt)} className="text-xs text-slate-400">
                      {formatRelative(e.createdAt)}
                    </time>
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>
      </section>

      <AddCopyModal open={adding} onClose={() => setAdding(false)} />
    </>
  )
}

function RankedList({
  loading,
  emptyText,
  items,
}: {
  loading: boolean
  emptyText: string
  items: { key: number; to: string; cover: ReactNode; title: string; sub?: string; value: number; unit: string }[]
}) {
  if (loading) {
    return (
      <ul>
        {Array.from({ length: 4 }).map((_, i) => (
          <li key={i} className="px-5 py-3">
            <Skeleton className="h-10" />
          </li>
        ))}
      </ul>
    )
  }
  if (items.length === 0) return <EmptyState title={emptyText} />
  return (
    <ol className="divide-y divide-slate-100 dark:divide-slate-800">
      {items.map((it, i) => (
        <li key={it.key}>
          <Link to={it.to} className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50">
            <span className="w-4 text-sm font-semibold text-slate-400" aria-hidden>
              {i + 1}
            </span>
            <span className="w-9 shrink-0">{it.cover}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-slate-900 dark:text-slate-100">{it.title}</span>
              {it.sub && <span className="block truncate text-xs text-slate-500">{it.sub}</span>}
            </span>
            <span className="text-sm font-semibold tabular-nums text-slate-700 dark:text-slate-200">
              {it.value} <span className="text-xs font-normal text-slate-400">{it.unit}</span>
            </span>
          </Link>
        </li>
      ))}
    </ol>
  )
}
