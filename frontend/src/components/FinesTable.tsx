import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Fine } from '../api/types'
import { useMoney } from '../hooks/settings'
import { formatDate } from '../lib/format'
import { FineDetailDialog, PaymentDialog, WaiveDialog } from './FineDialogs'
import { REASON_LABEL } from './PaymentReceipt'
import { FineStatusBadge } from './StatusBadge'
import { Badge, Button, EmptyState, Table, Td, Th } from './ui'

export function FinesTable({
  fines,
  showMember,
  staffActions,
  emptyTitle = 'No fines',
}: {
  fines: Fine[]
  showMember?: boolean
  staffActions?: boolean
  emptyTitle?: string
}) {
  const money = useMoney()
  const [paying, setPaying] = useState<Fine | null>(null)
  const [waiving, setWaiving] = useState<Fine | null>(null)
  const [viewing, setViewing] = useState<number | null>(null)

  if (fines.length === 0) return <EmptyState title={emptyTitle} />

  return (
    <>
      <Table>
        <thead>
          <tr>
            {showMember && <Th>Member</Th>}
            <Th>Reason</Th>
            <Th className="hidden sm:table-cell">Date</Th>
            <Th className="text-right">Amount</Th>
            <Th className="text-right">Owed</Th>
            <Th>Status</Th>
            {staffActions && (
              <Th className="text-right">
                <span className="sr-only">Actions</span>
              </Th>
            )}
          </tr>
        </thead>
        <tbody>
          {fines.map((f) => (
            <tr key={f.id}>
              {showMember && (
                <Td>
                  <Link to={`/members/${f.memberId}`} className="font-medium hover:text-indigo-600">
                    {f.memberName}
                  </Link>
                  <span className="block font-mono text-xs text-slate-500">{f.memberCard}</span>
                </Td>
              )}
              <Td>
                <span className="block font-medium text-slate-800 dark:text-slate-200">{REASON_LABEL[f.reason] ?? f.reason}</span>
                <span className="block max-w-64 truncate text-xs text-slate-500">{f.bookTitle ?? f.note ?? ''}</span>
              </Td>
              <Td className="hidden whitespace-nowrap sm:table-cell">{formatDate(f.createdAt)}</Td>
              <Td className="whitespace-nowrap text-right tabular-nums">
                {money(f.amount)}
                {f.paidAmount > 0 && <span className="block text-xs text-slate-500">{money(f.paidAmount)} paid</span>}
              </Td>
              <Td className="whitespace-nowrap text-right font-semibold tabular-nums">{f.status === 'UNPAID' ? money(f.balance) : '–'}</Td>
              <Td>{f.status === 'UNPAID' && f.paidAmount > 0 ? <Badge tone="amber">Part paid</Badge> : <FineStatusBadge status={f.status} />}</Td>
              {staffActions && (
                <Td className="text-right">
                  <div className="flex justify-end gap-1.5">
                    {f.status === 'UNPAID' && (
                      <>
                        <Button size="sm" onClick={() => setPaying(f)}>
                          Take payment
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setWaiving(f)}>
                          Waive
                        </Button>
                      </>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setViewing(f.id)}
                      aria-label={`Details of the ${REASON_LABEL[f.reason] ?? 'charge'} for ${f.memberName}`}
                    >
                      Details
                    </Button>
                  </div>
                </Td>
              )}
            </tr>
          ))}
        </tbody>
      </Table>
      {staffActions && (
        <>
          <PaymentDialog fine={paying} onClose={() => setPaying(null)} />
          <WaiveDialog fine={waiving} onClose={() => setWaiving(null)} />
          <FineDetailDialog fineId={viewing} onClose={() => setViewing(null)} />
        </>
      )}
    </>
  )
}
