import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { finesApi } from '../api/endpoints'
import type { Fine } from '../api/types'
import { useToast } from '../hooks/toast'
import { useMoney } from '../hooks/settings'
import { formatDate, titleCase } from '../lib/format'
import { FineStatusBadge } from './StatusBadge'
import { Modal } from './Modal'
import { Button, EmptyState, Field, Input, Table, Td, Th } from './ui'

export function FinesTable({ fines, showMember, staffActions, emptyTitle = 'No fines' }: {
  fines: Fine[]
  showMember?: boolean
  staffActions?: boolean
  emptyTitle?: string
}) {
  const toast = useToast()
  const money = useMoney()
  const qc = useQueryClient()
  const [busyId, setBusyId] = useState<number | null>(null)
  const [waiving, setWaiving] = useState<Fine | null>(null)
  const [note, setNote] = useState('')

  const refresh = () => {
    for (const k of [['fines'], ['users'], ['dashboard'], ['me']]) void qc.invalidateQueries({ queryKey: k })
  }

  const pay = async (f: Fine) => {
    setBusyId(f.id)
    try {
      await finesApi.pay(f.id)
      toast.success(`Recorded payment of ${money(f.amount)}`)
      refresh()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusyId(null)
    }
  }

  const waive = async () => {
    if (!waiving) return
    setBusyId(waiving.id)
    try {
      await finesApi.waive(waiving.id, note.trim() || undefined)
      toast.success('Fine waived')
      setWaiving(null)
      setNote('')
      refresh()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusyId(null)
    }
  }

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
                </Td>
              )}
              <Td>
                <span className="block font-medium text-slate-800 dark:text-slate-200">{titleCase(f.reason)}</span>
                <span className="block max-w-64 truncate text-xs text-slate-500">{f.bookTitle ?? f.note ?? ''}</span>
              </Td>
              <Td className="hidden whitespace-nowrap sm:table-cell">{formatDate(f.createdAt)}</Td>
              <Td className="whitespace-nowrap text-right font-semibold tabular-nums">{money(f.amount)}</Td>
              <Td>
                <FineStatusBadge status={f.status} />
              </Td>
              {staffActions && (
                <Td className="text-right">
                  {f.status === 'UNPAID' && (
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" loading={busyId === f.id && !waiving} onClick={() => pay(f)}>
                        Paid
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setWaiving(f)}>
                        Waive
                      </Button>
                    </div>
                  )}
                </Td>
              )}
            </tr>
          ))}
        </tbody>
      </Table>
      <Modal
        open={!!waiving}
        onClose={() => setWaiving(null)}
        title="Waive this fine?"
        description={waiving ? `${money(waiving.amount)} for ${waiving.memberName}` : undefined}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setWaiving(null)}>
              Cancel
            </Button>
            <Button loading={busyId === waiving?.id} onClick={waive}>
              Waive fine
            </Button>
          </>
        }
      >
        <Field label="Reason (optional)">
          {(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. First late return" />}
        </Field>
      </Modal>
    </>
  )
}
