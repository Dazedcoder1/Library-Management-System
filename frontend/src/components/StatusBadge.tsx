import type { CopyCondition, CopyStatus, FineStatus, HoldStatus, Loan, UserStatus } from '../api/types'
import { Badge } from './ui'
import { titleCase } from '../lib/format'

const copyTone: Record<CopyStatus, 'green' | 'blue' | 'violet' | 'amber' | 'red' | 'gray'> = {
  AVAILABLE: 'green',
  ON_LOAN: 'blue',
  ON_HOLD_SHELF: 'violet',
  DAMAGED: 'amber',
  LOST: 'red',
  WITHDRAWN: 'gray',
}

/** How worn a copy is, in words. */
export const CONDITION_LABEL: Record<CopyCondition, string> = { NEW: 'New', GOOD: 'Good', FAIR: 'Fair', POOR: 'Poor' }

export function CopyStatusBadge({ status }: { status: CopyStatus }) {
  return <Badge tone={copyTone[status]}>{status === 'ON_HOLD_SHELF' ? 'On hold shelf' : titleCase(status)}</Badge>
}

export function LoanStatusBadge({ loan }: { loan: Loan }) {
  if (loan.status === 'RETURNED') return <Badge tone="gray">Returned</Badge>
  if (loan.status === 'LOST') return <Badge tone="red">Lost</Badge>
  if (loan.overdue) return <Badge tone="red">Overdue {loan.daysOverdue}d</Badge>
  return <Badge tone="blue">On loan</Badge>
}

const holdTone: Record<HoldStatus, 'amber' | 'green' | 'gray' | 'red' | 'blue'> = {
  WAITING: 'amber',
  READY: 'green',
  FULFILLED: 'blue',
  CANCELLED: 'gray',
  EXPIRED: 'red',
}

export function HoldStatusBadge({ status, position }: { status: HoldStatus; position?: number }) {
  return (
    <Badge tone={holdTone[status]}>
      {status === 'READY' ? 'Ready for pickup' : status === 'WAITING' && position ? `Waiting · #${position}` : titleCase(status)}
    </Badge>
  )
}

export function FineStatusBadge({ status }: { status: FineStatus }) {
  return <Badge tone={status === 'UNPAID' ? 'red' : status === 'PAID' ? 'green' : 'gray'}>{titleCase(status)}</Badge>
}

export function UserStatusBadge({ status }: { status: UserStatus }) {
  return <Badge tone={status === 'ACTIVE' ? 'green' : 'amber'}>{titleCase(status)}</Badge>
}
