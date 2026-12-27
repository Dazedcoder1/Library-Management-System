import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Ban, Mail, Pencil, Phone, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { finesApi, holdsApi, loansApi, paymentsApi, usersApi } from '../api/endpoints'
import type { Role, User, UserStatus } from '../api/types'
import { ApiError, errorMessage } from '../api/client'
import { useAuth } from '../hooks/auth'
import { useToast } from '../hooks/toast'
import { useMoney } from '../hooks/settings'
import { formatDate, titleCase } from '../lib/format'
import { Avatar } from '../components/Avatar'
import { ConfirmButton } from '../components/ConfirmButton'
import { LoansTable } from '../components/LoansTable'
import { HoldsTable } from '../components/HoldsTable'
import { FinesTable } from '../components/FinesTable'
import { PaymentsTable } from '../components/PaymentsTable'
import { AddFineModal } from '../components/AddFineModal'
import { LoanDetailModal } from '../components/LoanDetailModal'
import { EligibilityPanel, MemberActivity, StatusModal } from '../components/MemberStanding'
import { Modal } from '../components/Modal'
import { UserStatusBadge } from '../components/StatusBadge'
import { Badge, Button, Card, EmptyState, Field, Input, Select, Skeleton, Tabs } from '../components/ui'

function EditMemberModal({ member, open, onClose }: { member: User; open: boolean; onClose: () => void }) {
  const { isAdmin, user: me } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const [form, setForm] = useState({ fullName: member.fullName, phone: member.phone ?? '', status: member.status, role: member.role })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) setForm({ fullName: member.fullName, phone: member.phone ?? '', status: member.status, role: member.role })
  }, [open, member])

  const save = async () => {
    if (!form.fullName.trim()) {
      toast.error('Name is required')
      return
    }
    setBusy(true)
    try {
      const updated = await usersApi.update(member.id, {
        fullName: form.fullName.trim(),
        phone: form.phone.trim() || null,
        status: form.status,
        role: isAdmin ? form.role : undefined,
      })
      qc.setQueryData(['users', member.id], updated)
      void qc.invalidateQueries({ queryKey: ['users'] })
      toast.success('Member updated')
      onClose()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Edit member"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Full name">{(id) => <Input id={id} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />}</Field>
        <Field label="Phone">{(id) => <Input id={id} type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />}</Field>
        <Field label="Status" hint="Suspended members can't borrow, renew or place holds.">
          {(id) => (
            <Select id={id} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as UserStatus })}>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
            </Select>
          )}
        </Field>
        {isAdmin && (
          <Field label="Role" hint={me?.id === member.id ? "You can't change your own role." : undefined}>
            {(id) => (
              <Select id={id} value={form.role} disabled={me?.id === member.id} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
                <option value="MEMBER">Member</option>
                <option value="LIBRARIAN">Librarian</option>
                <option value="ADMIN">Admin</option>
              </Select>
            )}
          </Field>
        )}
      </div>
    </Modal>
  )
}

type Tab = 'loans' | 'history' | 'holds' | 'fines' | 'activity'

export default function MemberDetailPage() {
  const { id } = useParams()
  const memberId = Number(id)
  const { isAdmin, user: me } = useAuth()
  const toast = useToast()
  const money = useMoney()
  const [changingStatus, setChangingStatus] = useState(false)
  const [openLoan, setOpenLoan] = useState<number | null>(null)
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [tab, setTab] = useState<Tab>('loans')
  const [editing, setEditing] = useState(false)
  const [addingFine, setAddingFine] = useState(false)

  const member = useQuery({ queryKey: ['users', memberId], queryFn: () => usersApi.get(memberId) })
  const active = useQuery({
    queryKey: ['loans', 'member', memberId, 'ACTIVE'],
    queryFn: () => loansApi.list({ memberId, status: 'ACTIVE', size: 50 }),
  })
  const history = useQuery({
    queryKey: ['loans', 'member', memberId, 'RETURNED'],
    queryFn: () => loansApi.list({ memberId, status: 'RETURNED', size: 50 }),
    enabled: tab === 'history',
  })
  const holds = useQuery({
    queryKey: ['holds', 'member', memberId],
    queryFn: async () => (await holdsApi.list({ status: 'ALL', memberId, size: 100 })).content.filter((h) => h.memberId === memberId),
  })
  const fines = useQuery({
    queryKey: ['fines', 'member', memberId],
    queryFn: () => finesApi.list({ status: 'ALL', memberId, size: 100 }),
  })
  const payments = useQuery({
    queryKey: ['payments', 'member', memberId],
    queryFn: () => paymentsApi.list({ memberId, size: 50 }),
    enabled: tab === 'fines',
  })

  if (member.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32" />
        <Skeleton className="h-64" />
      </div>
    )
  }
  if (member.isError || !member.data) {
    return (
      <Card>
        <EmptyState
          title={member.error instanceof ApiError && member.error.status === 404 ? 'Member not found' : "Couldn't load this member"}
          description={errorMessage(member.error)}
          action={
            <Link to="/members">
              <Button>Back to members</Button>
            </Link>
          }
        />
      </Card>
    )
  }

  const m = member.data
  return (
    <>
      <Link to="/members" className="mb-5 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white">
        <ArrowLeft className="size-4" /> Members
      </Link>

      <Card className="p-5 sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <Avatar name={m.fullName} className="size-16 text-lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">{m.fullName}</h1>
              <UserStatusBadge status={m.status} />
              {m.role !== 'MEMBER' && <Badge tone="violet">{titleCase(m.role)}</Badge>}
            </div>
            <p className="mt-1 font-mono text-sm text-indigo-600 dark:text-indigo-400">{m.cardNumber}</p>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-500 dark:text-slate-400">
              <a href={`mailto:${m.email}`} className="inline-flex items-center gap-1.5 hover:text-indigo-600">
                <Mail className="size-4" /> {m.email}
              </a>
              {m.phone && (
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="size-4" /> {m.phone}
                </span>
              )}
              <span>Member since {formatDate(m.createdAt)}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              <Pencil className="size-4" /> Edit
            </Button>
            <Button variant="outline" size="sm" onClick={() => setAddingFine(true)}>
              <Plus className="size-4" /> Fine
            </Button>
            {me?.id !== m.id && (m.role === 'MEMBER' || isAdmin) && (
              <Button variant="outline" size="sm" onClick={() => setChangingStatus(true)}>
                {m.status === 'ACTIVE' ? (
                  <>
                    <Ban className="size-4 text-rose-500" /> Suspend
                  </>
                ) : (
                  <>
                    <RotateCcw className="size-4" /> Reactivate
                  </>
                )}
              </Button>
            )}
            {isAdmin && (
              <ConfirmButton
                variant="outline"
                size="sm"
                title="Delete this account?"
                message={`${m.fullName}'s account will be removed. Accounts with books on loan or unpaid fines can't be deleted.`}
                confirmLabel="Delete account"
                onConfirm={async () => {
                  try {
                    await usersApi.remove(m.id)
                    toast.success('Account deleted')
                    void qc.invalidateQueries({ queryKey: ['users'] })
                    navigate('/members')
                  } catch (e) {
                    toast.error(e)
                  }
                }}
              >
                <Trash2 className="size-4 text-rose-500" /> Delete
              </ConfirmButton>
            )}
          </div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: 'On loan', value: m.activeLoans },
            { label: 'Overdue', value: m.overdueLoans, bad: m.overdueLoans > 0 },
            { label: 'Holds', value: holds.data?.length ?? '—' },
            { label: 'Unpaid fines', value: money(m.outstandingFines), bad: m.outstandingFines > 0 },
          ].map((s) => (
            <div key={s.label} className="rounded-xl bg-slate-50 px-4 py-3 dark:bg-slate-800/50">
              <p className="text-xs text-slate-500">{s.label}</p>
              <p className={s.bad ? 'text-xl font-semibold text-rose-600 dark:text-rose-400' : 'text-xl font-semibold text-slate-900 dark:text-white'}>{s.value}</p>
            </div>
          ))}
        </div>
        <EligibilityPanel memberId={m.id} />
      </Card>

      <Card className="mt-6">
        <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              { value: 'loans', label: 'On loan', count: active.data?.totalElements },
              { value: 'holds', label: 'Holds', count: holds.data?.length },
              { value: 'fines', label: 'Fines', count: fines.data?.totalElements },
              { value: 'history', label: 'History' },
              { value: 'activity', label: 'Activity' },
            ]}
          />
        </div>
        {tab === 'loans' &&
          (active.data ? (
            <LoansTable loans={active.data.content} staffActions emptyTitle="Nothing on loan" onOpen={(l) => setOpenLoan(l.id)} />
          ) : (
            <Skeleton className="m-5 h-24" />
          ))}
        {tab === 'history' &&
          (history.data ? (
            <>
              <LoansTable loans={history.data.content} emptyTitle="No past loans" onOpen={(l) => setOpenLoan(l.id)} />
              <p className="px-5 py-3 text-sm">
                <Link to={`/circulation?tab=ALL&member=${m.id}`} className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">
                  Search and filter all of {m.fullName}'s transactions
                </Link>
              </p>
            </>
          ) : (
            <Skeleton className="m-5 h-24" />
          ))}
        {tab === 'holds' && (holds.data ? <HoldsTable holds={holds.data} staffActions emptyTitle="No active holds" /> : <Skeleton className="m-5 h-24" />)}
        {tab === 'fines' &&
          (fines.data ? <FinesTable fines={fines.data.content} staffActions emptyTitle="No fines" /> : <Skeleton className="m-5 h-24" />)}
        {tab === 'fines' && payments.data && payments.data.totalElements > 0 && (
          <section aria-label="Payment history" className="border-t border-slate-100 dark:border-slate-800">
            <h3 className="px-5 pt-4 text-sm font-semibold text-slate-700 dark:text-slate-300">Payment history</h3>
            <PaymentsTable payments={payments.data.content} showMember={false} empty="No payments" />
          </section>
        )}
        {tab === 'activity' && <MemberActivity memberId={m.id} />}
      </Card>

      <EditMemberModal member={m} open={editing} onClose={() => setEditing(false)} />
      <AddFineModal open={addingFine} onClose={() => setAddingFine(false)} member={m} />
      {changingStatus && <StatusModal member={m} onClose={() => setChangingStatus(false)} />}
      <LoanDetailModal loanId={openLoan} onClose={() => setOpenLoan(null)} />
    </>
  )
}
