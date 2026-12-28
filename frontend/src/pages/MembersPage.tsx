import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy as CopyIcon, KeyRound, Search, UserPlus } from 'lucide-react'
import { usersApi, type MemberSort, type MemberStanding } from '../api/endpoints'
import type { Role, UserStatus } from '../api/types'
import { ApiError, errorMessage } from '../api/client'
import { useAuth } from '../hooks/auth'
import { useToast } from '../hooks/toast'
import { useMoney } from '../hooks/settings'
import { useDebounce } from '../hooks/useDebounce'
import { generatePassword } from '../lib/password'
import { formatDate, titleCase } from '../lib/format'
import { Avatar } from '../components/Avatar'
import { Modal } from '../components/Modal'
import { Pagination } from '../components/Pagination'
import { UserStatusBadge } from '../components/StatusBadge'
import { Badge, Button, Card, EmptyState, Field, Input, PageHeader, Select, Skeleton, Table, Td, Th } from '../components/ui'

function CreateMemberModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { isAdmin } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', password: '', role: 'MEMBER' as Role })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      setForm({ fullName: '', email: '', phone: '', password: generatePassword(), role: 'MEMBER' })
      setErrors({})
    }
  }, [open])

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const errs: Record<string, string> = {}
    if (!form.fullName.trim()) errs.fullName = 'Name is required'
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) errs.email = 'Enter a valid email'
    if (form.password.length < 8) errs.password = 'Use at least 8 characters'
    setErrors(errs)
    if (Object.keys(errs).length) return
    setBusy(true)
    try {
      const u = await usersApi.create({
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim() || undefined,
        password: form.password,
        role: isAdmin ? form.role : undefined,
      })
      toast.success(`${u.fullName} added with card ${u.cardNumber}`)
      void qc.invalidateQueries({ queryKey: ['users'] })
      onClose()
      navigate(`/members/${u.id}`)
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) setErrors(err.fieldErrors)
      toast.error(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add a member"
      description="They can sign in with this email and password, and change the password later."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="create-member" loading={busy}>
            Create account
          </Button>
        </>
      }
    >
      <form id="create-member" onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Full name" error={errors.fullName}>
          {(id) => <Input id={id} value={form.fullName} onChange={set('fullName')} />}
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Email" error={errors.email}>
            {(id) => <Input id={id} type="email" value={form.email} onChange={set('email')} />}
          </Field>
          <Field label="Phone (optional)" error={errors.phone}>
            {(id) => <Input id={id} type="tel" value={form.phone} onChange={set('phone')} />}
          </Field>
        </div>
        <Field label="Temporary password" error={errors.password} hint="Share it with the member privately.">
          {(id) => (
            <div className="flex gap-2">
              <Input id={id} value={form.password} onChange={set('password')} className="font-mono" />
              <Button variant="outline" size="icon" aria-label="Generate a new password" title="Generate" onClick={() => setForm((f) => ({ ...f, password: generatePassword() }))}>
                <KeyRound className="size-4" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                aria-label="Copy password"
                title="Copy"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(form.password)
                    toast.info('Password copied')
                  } catch {
                    toast.error('Could not copy. Select the password and copy it instead.')
                  }
                }}
              >
                <CopyIcon className="size-4" />
              </Button>
            </div>
          )}
        </Field>
        {isAdmin && (
          <Field label="Role" hint="Librarians can run the desk. Admins can also change settings and roles.">
            {(id) => (
              <Select id={id} value={form.role} onChange={set('role')}>
                <option value="MEMBER">Member</option>
                <option value="LIBRARIAN">Librarian</option>
                <option value="ADMIN">Admin</option>
              </Select>
            )}
          </Field>
        )}
      </form>
    </Modal>
  )
}

export default function MembersPage() {
  const money = useMoney()
  const [params] = useSearchParams()
  const [q, setQ] = useState(() => params.get('q') ?? '')
  const [role, setRole] = useState<Role | ''>('')
  const [status, setStatus] = useState<UserStatus | ''>('')
  const [standing, setStanding] = useState<MemberStanding | ''>(() => (params.get('standing') as MemberStanding | null) ?? '')
  const [sort, setSort] = useState<MemberSort>('name')
  const [page, setPage] = useState(0)
  const [creating, setCreating] = useState(false)
  const debouncedQ = useDebounce(q.trim(), 300)

  useEffect(() => setPage(0), [debouncedQ, role, status, standing, sort])

  const users = useQuery({
    queryKey: ['users', 'list', debouncedQ, role, status, standing, sort, page],
    queryFn: ({ signal }) => usersApi.list({ q: debouncedQ || undefined, role, status, standing, sort, page, size: 20 }, signal),
    placeholderData: keepPreviousData,
  })

  return (
    <>
      <PageHeader
        title="Members"
        description="Everyone with a library account."
        actions={
          <Button size="sm" onClick={() => setCreating(true)}>
            <UserPlus className="size-4" /> Add member
          </Button>
        }
      />
      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 xl:flex-row xl:items-center dark:border-slate-800">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input type="search" aria-label="Search members" autoFocus={params.get('focus') === 'search'} placeholder="Name, email or card number" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <Select aria-label="Needs attention" value={standing} onChange={(e) => setStanding(e.target.value as MemberStanding | '')} className="sm:w-44">
              <option value="">Everyone</option>
              <option value="loans">Has books out</option>
              <option value="overdue">Has overdue books</option>
              <option value="fines">Owes fines</option>
            </Select>
            <Select aria-label="Sort members" value={sort} onChange={(e) => setSort(e.target.value as MemberSort)} className="sm:w-44">
              <option value="name">Name A to Z</option>
              <option value="newest">Newest members</option>
              <option value="oldest">Longest members</option>
              <option value="loans">Most books out</option>
              <option value="overdue">Most overdue</option>
              <option value="fines">Highest fines</option>
            </Select>
            <Select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value as Role | '')} className="sm:w-36">
              <option value="">All roles</option>
              <option value="MEMBER">Members</option>
              <option value="LIBRARIAN">Librarians</option>
              <option value="ADMIN">Admins</option>
            </Select>
            <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as UserStatus | '')} className="sm:w-36">
              <option value="">Any status</option>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
            </Select>
          </div>
        </div>
        {users.isLoading && (
          <div className="space-y-2 p-5">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        )}
        {users.isError && <EmptyState title="Couldn't load members" description={errorMessage(users.error)} />}
        {users.data && users.data.content.length === 0 && <EmptyState title="No members found" description={standing ? 'Nobody matches this filter right now.' : 'Try another search.'} />}
        {users.data && users.data.content.length > 0 && (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Name</Th>
                  <Th className="hidden md:table-cell">Card</Th>
                  <Th className="hidden lg:table-cell">Joined</Th>
                  <Th className="text-center">Loans</Th>
                  <Th className="hidden text-right sm:table-cell">Fines</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {users.data.content.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                    <Td>
                      <Link to={`/members/${u.id}`} className="flex items-center gap-3">
                        <Avatar name={u.fullName} className="size-8" />
                        <span className="min-w-0">
                          <span className="flex items-center gap-2">
                            <span className="truncate font-medium text-slate-900 hover:text-indigo-600 dark:text-white">{u.fullName}</span>
                            {u.role !== 'MEMBER' && <Badge tone="violet">{titleCase(u.role)}</Badge>}
                          </span>
                          <span className="block truncate text-xs text-slate-500">{u.email}</span>
                        </span>
                      </Link>
                    </Td>
                    <Td className="hidden font-mono text-xs md:table-cell">{u.cardNumber}</Td>
                    <Td className="hidden whitespace-nowrap lg:table-cell">{formatDate(u.createdAt)}</Td>
                    <Td className="text-center">
                      {u.activeLoans}
                      {u.overdueLoans > 0 && <span className="ml-1 text-xs text-rose-600">({u.overdueLoans} late)</span>}
                    </Td>
                    <Td className={u.outstandingFines > 0 ? 'hidden text-right font-medium text-rose-600 sm:table-cell dark:text-rose-400' : 'hidden text-right sm:table-cell'}>
                      {money(u.outstandingFines)}
                    </Td>
                    <Td>
                      <UserStatusBadge status={u.status} />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <div className="px-4">
              <Pagination page={users.data.page} totalPages={users.data.totalPages} totalElements={users.data.totalElements} onChange={setPage} />
            </div>
          </>
        )}
      </Card>
      <CreateMemberModal open={creating} onClose={() => setCreating(false)} />
    </>
  )
}
