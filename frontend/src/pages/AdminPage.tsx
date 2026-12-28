import { lazy, Suspense, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  BookCopy,
  BookOpenText,
  Download,
  KeyRound,
  Library,
  MessageSquareText,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react'
import { adminApi, booksApi, usersApi } from '../api/endpoints'
import type { BulkAction, Role, User, UserStatus } from '../api/types'
import { ApiError } from '../api/client'
import { useAuth } from '../hooks/auth'
import { useToast } from '../hooks/toast'
import { useDebounce } from '../hooks/useDebounce'
import { formatDate, formatDateTime, formatRelative, titleCase } from '../lib/format'
import { StatCard } from '../components/StatCard'
import { BookCover } from '../components/BookCover'
import { StarRating } from '../components/StarRating'
import { Pagination } from '../components/Pagination'
import { Modal } from '../components/Modal'
import { ConfirmButton } from '../components/ConfirmButton'
import { Avatar } from '../components/Avatar'
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input, PageHeader, Select, Skeleton, Spinner, Table, Td, Th } from '../components/ui'
import { cn } from '../lib/cn'

const SettingsPage = lazy(() => import('./SettingsPage'))

type Section = 'overview' | 'users' | 'books' | 'reviews' | 'activity' | 'free' | 'settings'

const SECTIONS: { value: Section; label: string; icon: typeof Users }[] = [
  { value: 'overview', label: 'Overview', icon: Activity },
  { value: 'users', label: 'Users', icon: Users },
  { value: 'books', label: 'Books', icon: Library },
  { value: 'reviews', label: 'Reviews', icon: MessageSquareText },
  { value: 'activity', label: 'Activity log', icon: ShieldCheck },
  { value: 'free', label: 'Free books', icon: BookOpenText },
  { value: 'settings', label: 'Settings', icon: KeyRound },
]

// ---------------------------------------------------------------- overview

function Overview() {
  const q = useQuery({ queryKey: ['admin', 'overview'], queryFn: adminApi.overview })
  if (!q.data) return <Skeleton className="h-80" />
  const o = q.data
  const max = Math.max(1, ...o.signupsByDay.map((d) => d.count))
  const signups = o.signupsByDay.reduce((n, d) => n + d.count, 0)
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          <StatCard key="u" label="People" value={o.users.total} icon={<Users className="size-5" />} hint={`${o.users.members} members · ${o.users.librarians + o.users.admins} staff`} />,
          <StatCard key="b" label="Titles" value={o.books.titles.toLocaleString()} tone="violet" icon={<Library className="size-5" />} hint={`${o.books.copies.toLocaleString()} copies`} />,
          <StatCard key="f" label="Free to read" value={o.books.freeBooks.toLocaleString()} tone="green" icon={<BookOpenText className="size-5" />} hint={`${o.books.textsStored.toLocaleString()} texts stored`} />,
          <StatCard key="r" label="Readers" value={o.reading.readers} tone="amber" icon={<BookCopy className="size-5" />} hint={`${o.reading.booksStarted} started · ${o.reading.booksFinished} finished`} />,
        ].map((card, i) => (
          <div key={i} className="animate-fade-up" style={{ animationDelay: `${i * 60}ms` }}>
            {card}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="New accounts" description={`${signups} in the last 30 days`} />
          <div className="flex h-44 items-end gap-1 px-5 pb-5" role="img" aria-label={`${signups} new accounts in the last 30 days`}>
            {o.signupsByDay.map((d, i) => (
              <div key={d.date} className="group relative flex h-full flex-1 items-end">
                <div
                  className="animate-grow-y w-full origin-bottom rounded-t bg-indigo-500/80 transition-colors group-hover:bg-indigo-500"
                  style={{ height: `${Math.max(3, (d.count / max) * 100)}%`, animationDelay: `${i * 15}ms`, opacity: d.count ? 1 : 0.25 }}
                />
                <span className="pointer-events-none absolute -top-7 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-slate-900 px-1.5 py-0.5 text-[10px] text-white group-hover:block">
                  {formatDate(d.date)}: {d.count}
                </span>
              </div>
            ))}
          </div>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Most read online" description={`${o.reviews} reviews written in all`} />
          {o.mostRead.length ? (
            <ol className="divide-y divide-slate-100 dark:divide-slate-800">
              {o.mostRead.map((m, i) => (
                <li key={m.bookId} className="flex items-center gap-3 px-5 py-2.5">
                  <span className="w-4 text-xs font-semibold text-slate-400">{i + 1}</span>
                  <div className="w-8 shrink-0">
                    <BookCover title={m.title} coverUrl={m.coverUrl} size="sm" />
                  </div>
                  <Link to={`/books/${m.bookId}`} className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800 hover:text-indigo-600 dark:text-slate-100">
                    {m.title}
                  </Link>
                  <span className="text-xs text-slate-500">{m.readers} reading</span>
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState title="Nobody is reading online yet" />
          )}
        </Card>
      </div>
      <StorageCard />
    </div>
  )
}

function StorageCard() {
  const q = useQuery({ queryKey: ['admin', 'storage'], queryFn: adminApi.storage })
  if (!q.data) return q.isLoading ? <Skeleton className="h-28" /> : null
  const st = q.data
  const bucket = st.kind === 'neon' || st.kind === 's3'
  const where =
    st.kind === 'neon'
      ? 'Covers and book files are kept in Neon storage.'
      : st.kind === 's3'
        ? 'Covers and book files are kept in an S3 bucket.'
        : st.kind === 'memory'
          ? 'Covers and book files are kept in the server\'s memory for now.'
          : 'Covers are kept in this browser.'
  const badge = st.kind === 'neon' ? 'Neon' : st.kind === 's3' ? 'S3' : st.kind === 'memory' ? 'Temporary' : 'Browser'
  return (
    <Card>
      <CardHeader
        title="File storage"
        description={where}
        action={<Badge tone={bucket ? 'green' : 'amber'}>{badge}</Badge>}
      />
      <div className="grid grid-cols-1 gap-4 px-5 pb-5 sm:grid-cols-3">
        <div className="min-w-0">
          <p className="text-xs text-slate-500 dark:text-slate-400">{bucket ? 'Bucket' : 'Where'}</p>
          <p className="truncate font-mono text-sm text-slate-800 dark:text-slate-100" title={st.location}>
            {st.location}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Book files</p>
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{st.bookFiles.toLocaleString()}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Uploaded covers</p>
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{st.uploadedCovers.toLocaleString()}</p>
        </div>
        {st.kind === 'memory' && (
          <p className="text-xs text-slate-500 sm:col-span-3 dark:text-slate-400">
            Uploads are lost when the server restarts. Deploy with neon deploy, which adds Neon storage, or set S3_BUCKET and its keys.
          </p>
        )}
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------- users

function PasswordModal({ user, onClose }: { user: User | null; onClose: () => void }) {
  const toast = useToast()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!user) return
    if (value.length < 8) {
      setError('Use at least 8 characters')
      return
    }
    setBusy(true)
    try {
      await adminApi.resetPassword(user.id, value)
      toast.success(`New password set for ${user.fullName}`)
      setValue('')
      onClose()
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors?.newPassword) setError(err.fieldErrors.newPassword)
      else toast.error(err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open={!!user}
      onClose={onClose}
      title="Set a new password"
      description={user ? `${user.fullName} signs in with this password from now on. Let them know it in person.` : undefined}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={() => submit()}>
            Set password
          </Button>
        </>
      }
    >
      <form onSubmit={submit}>
        <Field label="New password" error={error ?? undefined} hint="At least 8 characters">
          {(id) => <Input id={id} type="password" autoComplete="new-password" value={value} onChange={(e) => setValue(e.target.value)} />}
        </Field>
      </form>
    </Modal>
  )
}

function UsersSection() {
  const { user: me } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [role, setRole] = useState<Role | ''>('')
  const [status, setStatus] = useState<UserStatus | ''>('')
  const [page, setPage] = useState(0)
  const [resetFor, setResetFor] = useState<User | null>(null)
  const search = useDebounce(q)
  const users = useQuery({
    queryKey: ['users', { q: search, role, status, page, size: 15 }],
    queryFn: ({ signal }) => usersApi.list({ q: search, role, status, page, size: 15 }, signal),
    placeholderData: keepPreviousData,
  })

  const update = async (u: User, change: { role?: Role; status?: UserStatus }) => {
    try {
      await usersApi.update(u.id, { fullName: u.fullName, phone: u.phone, status: change.status ?? u.status, role: change.role ?? u.role })
      toast.success(change.role ? `${u.fullName} is now ${titleCase(change.role).toLowerCase()}` : change.status === 'SUSPENDED' ? `${u.fullName} is suspended` : `${u.fullName} is active again`)
      void qc.invalidateQueries({ queryKey: ['users'] })
      void qc.invalidateQueries({ queryKey: ['admin'] })
    } catch (e) {
      toast.error(e)
    }
  }

  return (
    <Card>
      <div className="flex flex-col gap-2 border-b border-slate-100 p-4 sm:flex-row dark:border-slate-800">
        <Input placeholder="Search by name, email or card" value={q} onChange={(e) => (setQ(e.target.value), setPage(0))} className="sm:max-w-xs" aria-label="Search users" />
        <Select value={role} onChange={(e) => (setRole(e.target.value as Role | ''), setPage(0))} className="sm:w-40" aria-label="Role">
          <option value="">All roles</option>
          <option value="ADMIN">Admins</option>
          <option value="LIBRARIAN">Librarians</option>
          <option value="MEMBER">Members</option>
        </Select>
        <Select value={status} onChange={(e) => (setStatus(e.target.value as UserStatus | ''), setPage(0))} className="sm:w-40" aria-label="Status">
          <option value="">Any status</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
        </Select>
      </div>
      {!users.data ? (
        <Skeleton className="m-4 h-64" />
      ) : (
        <>
          <Table>
            <thead>
              <tr>
                <Th>Person</Th>
                <Th>Role</Th>
                <Th>Status</Th>
                <Th className="hidden md:table-cell">Joined</Th>
                <Th className="text-right">Actions</Th>
              </tr>
            </thead>
            <tbody>
              {users.data.content.map((u) => {
                const self = u.id === me?.id
                return (
                  <tr key={u.id} className="transition-colors hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <Td>
                      <div className="flex items-center gap-3">
                        <Avatar name={u.fullName} className="size-8" />
                        <div className="min-w-0">
                          <Link to={`/members/${u.id}`} className="block truncate font-medium text-slate-900 hover:text-indigo-600 dark:text-white">
                            {u.fullName}
                          </Link>
                          <p className="truncate text-xs text-slate-500">{u.email}</p>
                        </div>
                      </div>
                    </Td>
                    <Td>
                      <Select
                        value={u.role}
                        disabled={self}
                        onChange={(e) => update(u, { role: e.target.value as Role })}
                        className="h-8 w-32 text-xs"
                        aria-label={`Role for ${u.fullName}`}
                      >
                        <option value="ADMIN">Admin</option>
                        <option value="LIBRARIAN">Librarian</option>
                        <option value="MEMBER">Member</option>
                      </Select>
                    </Td>
                    <Td>
                      <Badge tone={u.status === 'ACTIVE' ? 'green' : 'red'}>{titleCase(u.status)}</Badge>
                    </Td>
                    <Td className="hidden text-xs text-slate-500 md:table-cell">{formatDate(u.createdAt)}</Td>
                    <Td className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => setResetFor(u)} aria-label={`Set a new password for ${u.fullName}`} title="Set password">
                          <KeyRound className="size-4" />
                        </Button>
                        {!self && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => update(u, { status: u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' })}
                            aria-label={u.status === 'ACTIVE' ? `Suspend ${u.fullName}` : `Reactivate ${u.fullName}`}
                            title={u.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
                          >
                            {u.status === 'ACTIVE' ? <UserX className="size-4 text-amber-500" /> : <UserCheck className="size-4 text-emerald-500" />}
                          </Button>
                        )}
                        {!self && (
                          <ConfirmButton
                            size="sm"
                            variant="ghost"
                            title={`Delete ${u.fullName}?`}
                            message="Their account is removed for good. People with loans, fines or history can't be deleted; suspend them instead."
                            confirmLabel="Delete account"
                            aria-label={`Delete ${u.fullName}`}
                            onConfirm={async () => {
                              try {
                                await usersApi.remove(u.id)
                                toast.success('Account deleted')
                                void qc.invalidateQueries({ queryKey: ['users'] })
                                void qc.invalidateQueries({ queryKey: ['admin'] })
                              } catch (e) {
                                toast.error(e)
                              }
                            }}
                          >
                            <Trash2 className="size-4 text-rose-500" />
                          </ConfirmButton>
                        )}
                      </div>
                    </Td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
          <div className="px-4">
            <Pagination page={users.data.page} totalPages={users.data.totalPages} totalElements={users.data.totalElements} onChange={setPage} />
          </div>
        </>
      )}
      <PasswordModal user={resetFor} onClose={() => setResetFor(null)} />
    </Card>
  )
}

// ---------------------------------------------------------------- books

function BooksSection() {
  const toast = useToast()
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [genre, setGenre] = useState('')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [action, setAction] = useState<BulkAction>('SET_GENRE')
  const [newGenre, setNewGenre] = useState('')
  const [busy, setBusy] = useState(false)
  const search = useDebounce(q)
  const genres = useQuery({ queryKey: ['books', 'genres'], queryFn: booksApi.genres })
  const books = useQuery({
    queryKey: ['books', 'list', { q: search, genre, page, size: 20, sort: 'title' }],
    queryFn: ({ signal }) => booksApi.list({ q: search, genre: genre || undefined, page, size: 20, sort: 'title' }, signal),
    placeholderData: keepPreviousData,
  })
  const rows = books.data?.content ?? []
  const allOnPage = rows.length > 0 && rows.every((b) => selected.has(b.id))

  const toggle = (id: number) =>
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const run = async () => {
    if (action === 'SET_GENRE' && !newGenre.trim()) {
      toast.error('Type the genre to move the books to')
      return
    }
    setBusy(true)
    try {
      const r = await adminApi.bulk({ ids: [...selected], action, genre: action === 'SET_GENRE' ? newGenre.trim() : undefined })
      if (r.done) toast.success(`Done for ${r.done} ${r.done === 1 ? 'book' : 'books'}${r.skipped ? `, ${r.skipped} skipped` : ''}`)
      if (r.errors.length) toast.error(r.errors.slice(0, 3).join(' · '))
      setSelected(new Set())
      void qc.invalidateQueries({ queryKey: ['books'] })
      void qc.invalidateQueries({ queryKey: ['admin'] })
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }

  const exportCsv = async () => {
    try {
      const res = await booksApi.exportCsv()
      const blob = await res.blob()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = 'books.csv'
      a.click()
      URL.revokeObjectURL(a.href)
    } catch (e) {
      toast.error(e)
    }
  }

  return (
    <Card>
      <div className="flex flex-col gap-2 border-b border-slate-100 p-4 lg:flex-row lg:items-center dark:border-slate-800">
        <Input placeholder="Search titles, authors, ISBN" value={q} onChange={(e) => (setQ(e.target.value), setPage(0))} className="lg:max-w-xs" aria-label="Search books" />
        <Select value={genre} onChange={(e) => (setGenre(e.target.value), setPage(0))} className="lg:w-48" aria-label="Genre">
          <option value="">All genres</option>
          {genres.data?.map((g) => (
            <option key={g.genre} value={g.genre}>
              {g.genre} ({g.count})
            </option>
          ))}
        </Select>
        <div className="flex gap-2 lg:ml-auto">
          <Link to="/books/new">
            <Button variant="outline">Add a book</Button>
          </Link>
          <Button variant="outline" onClick={exportCsv}>
            <Download className="size-4" /> Export CSV
          </Button>
        </div>
      </div>

      {selected.size > 0 && (
        <div className="animate-slide-down flex flex-wrap items-center gap-2 border-b border-indigo-100 bg-indigo-50/70 px-4 py-3 dark:border-indigo-500/20 dark:bg-indigo-500/10">
          <span className="text-sm font-medium text-indigo-800 dark:text-indigo-200">{selected.size} selected</span>
          <Select value={action} onChange={(e) => setAction(e.target.value as BulkAction)} className="h-8 w-44 text-xs" aria-label="Bulk action">
            <option value="SET_GENRE">Move to genre</option>
            <option value="ADD_COPY">Add one copy each</option>
            <option value="DELETE">Delete</option>
          </Select>
          {action === 'SET_GENRE' && (
            <Input
              list="admin-genres"
              value={newGenre}
              onChange={(e) => setNewGenre(e.target.value)}
              placeholder="Genre"
              className="h-8 w-44 text-xs"
              aria-label="New genre"
            />
          )}
          <datalist id="admin-genres">
            {genres.data?.map((g) => <option key={g.genre} value={g.genre} />)}
          </datalist>
          {action === 'DELETE' ? (
            <ConfirmButton
              size="sm"
              variant="danger"
              title={`Delete ${selected.size} ${selected.size === 1 ? 'book' : 'books'}?`}
              message="They and their copies are removed for good. Books with lending history are skipped."
              confirmLabel="Delete"
              onConfirm={run}
            >
              Apply
            </ConfirmButton>
          ) : (
            <Button size="sm" loading={busy} onClick={run}>
              Apply
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      )}

      {!books.data ? (
        <Skeleton className="m-4 h-64" />
      ) : (
        <>
          <Table>
            <thead>
              <tr>
                <Th className="w-10">
                  <input
                    type="checkbox"
                    checked={allOnPage}
                    onChange={() =>
                      setSelected((s) => {
                        const n = new Set(s)
                        for (const b of rows) {
                          if (allOnPage) n.delete(b.id)
                          else n.add(b.id)
                        }
                        return n
                      })
                    }
                    aria-label="Select every book on this page"
                    className="size-4 rounded accent-indigo-600"
                  />
                </Th>
                <Th>Book</Th>
                <Th className="hidden md:table-cell">Genre</Th>
                <Th className="text-right">Copies</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id} className={cn('transition-colors', selected.has(b.id) ? 'bg-indigo-50/60 dark:bg-indigo-500/10' : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/40')}>
                  <Td>
                    <input
                      type="checkbox"
                      checked={selected.has(b.id)}
                      onChange={() => toggle(b.id)}
                      aria-label={`Select ${b.title}`}
                      className="size-4 rounded accent-indigo-600"
                    />
                  </Td>
                  <Td>
                    <div className="flex items-center gap-3">
                      <div className="w-8 shrink-0">
                        <BookCover title={b.title} coverUrl={b.coverUrl} size="sm" />
                      </div>
                      <div className="min-w-0">
                        <Link to={`/books/${b.id}`} className="block truncate font-medium text-slate-900 hover:text-indigo-600 dark:text-white">
                          {b.title}
                        </Link>
                        <p className="truncate text-xs text-slate-500">{b.authors}</p>
                      </div>
                    </div>
                  </Td>
                  <Td className="hidden md:table-cell">{b.genre && <Badge>{b.genre}</Badge>}</Td>
                  <Td className="text-right tabular-nums text-slate-600 dark:text-slate-300">
                    {b.availableCopies}/{b.totalCopies}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="px-4">
            <Pagination page={books.data.page} totalPages={books.data.totalPages} totalElements={books.data.totalElements} onChange={setPage} />
          </div>
        </>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- reviews

function ReviewsSection() {
  const toast = useToast()
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [rating, setRating] = useState(0)
  const [page, setPage] = useState(0)
  const search = useDebounce(q)
  const reviews = useQuery({
    queryKey: ['admin', 'reviews', { q: search, rating, page }],
    queryFn: () => adminApi.reviews({ q: search || undefined, rating: rating || undefined, page, size: 15 }),
    placeholderData: keepPreviousData,
  })
  return (
    <Card>
      <div className="flex flex-col gap-2 border-b border-slate-100 p-4 sm:flex-row dark:border-slate-800">
        <Input placeholder="Search reviews, books or people" value={q} onChange={(e) => (setQ(e.target.value), setPage(0))} className="sm:max-w-xs" aria-label="Search reviews" />
        <Select value={rating} onChange={(e) => (setRating(Number(e.target.value)), setPage(0))} className="sm:w-40" aria-label="Rating">
          <option value={0}>Any rating</option>
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={n}>
              {n} {n === 1 ? 'star' : 'stars'}
            </option>
          ))}
        </Select>
      </div>
      {!reviews.data ? (
        <Skeleton className="m-4 h-64" />
      ) : reviews.data.content.length === 0 ? (
        <EmptyState icon={<MessageSquareText className="size-5" />} title="No reviews match" />
      ) : (
        <>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {reviews.data.content.map((r) => (
              <li key={r.id} className="flex gap-4 p-4">
                <Avatar name={r.memberName} className="size-9" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span className="font-medium text-slate-900 dark:text-white">{r.memberName}</span>
                    <StarRating value={r.rating} />
                    <span className="text-xs text-slate-500">on</span>
                    <Link to={`/books/${r.bookId}`} className="truncate font-medium text-indigo-600 hover:underline dark:text-indigo-300">
                      {r.bookTitle}
                    </Link>
                    <span className="text-xs text-slate-400">{formatRelative(r.createdAt)}</span>
                  </div>
                  {r.comment && <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{r.comment}</p>}
                </div>
                <ConfirmButton
                  size="sm"
                  variant="ghost"
                  title="Remove this review?"
                  message={`${r.memberName}'s review of ${r.bookTitle} is removed for good.`}
                  confirmLabel="Remove review"
                  aria-label={`Remove ${r.memberName}'s review`}
                  onConfirm={async () => {
                    try {
                      await booksApi.removeReview(r.id)
                      toast.success('Review removed')
                      void qc.invalidateQueries({ queryKey: ['admin'] })
                      void qc.invalidateQueries({ queryKey: ['book', r.bookId] })
                    } catch (e) {
                      toast.error(e)
                    }
                  }}
                >
                  <Trash2 className="size-4 text-rose-500" />
                </ConfirmButton>
              </li>
            ))}
          </ul>
          <div className="px-4">
            <Pagination page={reviews.data.page} totalPages={reviews.data.totalPages} totalElements={reviews.data.totalElements} onChange={setPage} />
          </div>
        </>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- activity

function ActivitySection() {
  const [q, setQ] = useState('')
  const [action, setAction] = useState('')
  const [page, setPage] = useState(0)
  const search = useDebounce(q)
  const actions = useQuery({ queryKey: ['admin', 'actions'], queryFn: adminApi.actions })
  const log = useQuery({
    queryKey: ['admin', 'activity', { q: search, action, page }],
    queryFn: () => adminApi.activity({ q: search || undefined, action: action || undefined, page, size: 25 }),
    placeholderData: keepPreviousData,
  })
  return (
    <Card>
      <div className="flex flex-col gap-2 border-b border-slate-100 p-4 sm:flex-row dark:border-slate-800">
        <Input placeholder="Search by person or detail" value={q} onChange={(e) => (setQ(e.target.value), setPage(0))} className="sm:max-w-xs" aria-label="Search activity" />
        <Select value={action} onChange={(e) => (setAction(e.target.value), setPage(0))} className="sm:w-56" aria-label="Kind of activity">
          <option value="">Everything</option>
          {actions.data?.map((a) => (
            <option key={a} value={a}>
              {titleCase(a.replace(/_/g, ' '))}
            </option>
          ))}
        </Select>
      </div>
      {!log.data ? (
        <Skeleton className="m-4 h-64" />
      ) : log.data.content.length === 0 ? (
        <EmptyState icon={<ShieldCheck className="size-5" />} title="Nothing matches" />
      ) : (
        <>
          <ol className="relative ml-6 border-l border-slate-200 py-2 dark:border-slate-800">
            {log.data.content.map((a) => (
              <li key={a.id} className="relative py-2.5 pl-6 pr-4">
                <span className="absolute -left-[5px] top-4 size-2.5 rounded-full bg-indigo-500 ring-4 ring-white dark:ring-slate-900" />
                <p className="text-sm text-slate-700 dark:text-slate-200">
                  <span className="font-medium text-slate-900 dark:text-white">{a.actorName}</span> {a.details}
                </p>
                <p className="mt-0.5 text-xs text-slate-500" title={formatDateTime(a.createdAt)}>
                  {titleCase(a.action.replace(/_/g, ' '))} · {formatRelative(a.createdAt)}
                </p>
              </li>
            ))}
          </ol>
          <div className="px-4">
            <Pagination page={log.data.page} totalPages={log.data.totalPages} totalElements={log.data.totalElements} onChange={setPage} />
          </div>
        </>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- free books

function FreeBooksSection() {
  const toast = useToast()
  const qc = useQueryClient()
  const [number, setNumber] = useState('')
  const [copies, setCopies] = useState('1')
  const [importing, setImporting] = useState(false)
  const [limit, setLimit] = useState('100')
  const [starting, setStarting] = useState(false)
  const status = useQuery({
    queryKey: ['admin', 'texts'],
    queryFn: adminApi.texts,
    refetchInterval: (q) => (q.state.data?.running ? 3000 : false),
  })

  const importBook = async (e: FormEvent) => {
    e.preventDefault()
    const id = Number(number)
    if (!Number.isInteger(id) || id < 1) {
      toast.error('Enter the number from the book’s Project Gutenberg address, like 1342')
      return
    }
    setImporting(true)
    try {
      const book = await adminApi.importGutenberg(id, Number(copies) || 0)
      toast.success(`Added ${book.title}`)
      setNumber('')
      void qc.invalidateQueries({ queryKey: ['books'] })
      void qc.invalidateQueries({ queryKey: ['admin'] })
    } catch (err) {
      toast.error(err)
    } finally {
      setImporting(false)
    }
  }

  const store = async () => {
    setStarting(true)
    try {
      qc.setQueryData(['admin', 'texts'], await adminApi.storeTexts(Number(limit) || 100))
      toast.success('Downloading book texts in the background')
    } catch (err) {
      toast.error(err)
    } finally {
      setStarting(false)
    }
  }

  const s = status.data
  const pct = s && s.freeBooks ? Math.round((s.stored / s.freeBooks) * 100) : 0

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader title="Add a free book" description="Copy the number from a Project Gutenberg address, like gutenberg.org/ebooks/1342 for Pride and Prejudice." />
        <form onSubmit={importBook} className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-[minmax(0,1fr)_8rem_auto] sm:items-end">
          <Field label="Book number">{(id) => <Input id={id} inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="1342" />}</Field>
          <Field label="Copies">{(id) => <Input id={id} type="number" min={0} max={50} value={copies} onChange={(e) => setCopies(e.target.value)} />}</Field>
          <Button type="submit" loading={importing}>
            Add book
          </Button>
        </form>
      </Card>
      <Card>
        <CardHeader title="Stored book texts" description="Saving texts in the library's own database makes books open faster and keeps them readable if Project Gutenberg is slow." />
        <div className="space-y-4 p-5">
          {s ? (
            <>
              <div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-600 dark:text-slate-300">
                    {s.stored.toLocaleString()} of {s.freeBooks.toLocaleString()} free books stored
                  </span>
                  <span className="tabular-nums text-slate-500">{pct}%</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div className={cn('h-full rounded-full bg-emerald-500 transition-[width] duration-700', s.running && 'animate-shimmer bg-[length:200%_100%] bg-gradient-to-r from-emerald-500 via-emerald-300 to-emerald-500')} style={{ width: `${pct}%` }} />
                </div>
              </div>
              {s.running && (
                <p className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                  <Spinner className="size-4" /> Downloading: {s.done} done, {s.queued} to go{s.failed ? `, ${s.failed} failed` : ''}
                </p>
              )}
              {s.lastError && <p className="text-xs text-rose-600 dark:text-rose-400">{s.lastError}</p>}
              <div className="flex items-end gap-2">
                <Field label="How many to download" className="w-44">
                  {(id) => <Input id={id} type="number" min={1} max={2000} value={limit} onChange={(e) => setLimit(e.target.value)} />}
                </Field>
                <Button onClick={store} loading={starting} disabled={s.running}>
                  Download texts
                </Button>
              </div>
            </>
          ) : (
            <Skeleton className="h-24" />
          )}
        </div>
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------- page

export default function AdminPage() {
  const [params, setParams] = useSearchParams()
  const section = (SECTIONS.find((s) => s.value === params.get('tab'))?.value ?? 'overview') as Section
  const set = (s: Section) => setParams(s === 'overview' ? {} : { tab: s }, { replace: true })

  return (
    <>
      <PageHeader title="Admin portal" description="Everything about the library in one place: people, books, reviews, reading and rules." />
      <nav className="relative -mx-4 mb-6 flex gap-1 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0" aria-label="Admin sections">
        {SECTIONS.map((s) => (
          <button
            key={s.value}
            type="button"
            onClick={() => set(s.value)}
            aria-current={section === s.value ? 'page' : undefined}
            className={cn(
              'relative inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition',
              section === s.value
                ? 'bg-slate-900 text-white shadow-md dark:bg-white dark:text-slate-900'
                : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800',
            )}
          >
            <s.icon className="size-4" />
            {s.label}
          </button>
        ))}
      </nav>
      <div key={section} className="animate-fade-up">
        {section === 'overview' && <Overview />}
        {section === 'users' && <UsersSection />}
        {section === 'books' && <BooksSection />}
        {section === 'reviews' && <ReviewsSection />}
        {section === 'activity' && <ActivitySection />}
        {section === 'free' && <FreeBooksSection />}
        {section === 'settings' && (
          <Suspense fallback={<Skeleton className="h-96" />}>
            <SettingsPage embedded />
          </Suspense>
        )}
      </div>
    </>
  )
}
