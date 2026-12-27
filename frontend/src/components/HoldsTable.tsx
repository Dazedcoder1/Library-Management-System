import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { BookOpenCheck, BookmarkCheck } from 'lucide-react'
import { holdsApi } from '../api/endpoints'
import type { Hold } from '../api/types'
import { useToast } from '../hooks/toast'
import { formatDate, formatRelative } from '../lib/format'
import { BookCover } from './BookCover'
import { ConfirmButton } from './ConfirmButton'
import { HoldStatusBadge } from './StatusBadge'
import { Button, EmptyState, Field, Table, Td, Textarea, Th } from './ui'
import { Modal } from './Modal'
import { useState } from 'react'

interface HoldsTableProps {
  holds: Hold[]
  showMember?: boolean
  staffActions?: boolean
  emptyTitle?: string
}

export function HoldsTable({ holds, showMember, staffActions, emptyTitle = 'No holds' }: HoldsTableProps) {
  const toast = useToast()
  const qc = useQueryClient()
  const [busyId, setBusyId] = useState<number | null>(null)
  const refresh = () => {
    for (const k of [['holds'], ['me'], ['loans'], ['dashboard'], ['book'], ['books'], ['users']]) void qc.invalidateQueries({ queryKey: k })
  }

  const [cancelling, setCancelling] = useState<Hold | null>(null)

  const shelve = async (h: Hold) => {
    setBusyId(h.id)
    try {
      await holdsApi.ready(h.id)
      toast.success(`“${h.bookTitle}” is on the hold shelf for ${h.memberName}. They've been told to collect it.`)
      refresh()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusyId(null)
    }
  }

  const checkout = async (h: Hold) => {
    setBusyId(h.id)
    try {
      const loan = await holdsApi.checkout(h.id)
      toast.success(`Lent “${loan.bookTitle}” to ${loan.memberName}. Due ${formatDate(loan.dueAt)}.`)
      refresh()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusyId(null)
    }
  }

  if (holds.length === 0) return <EmptyState title={emptyTitle} />

  return (
    <>
      <Table>
        <thead>
          <tr>
            <Th>Book</Th>
            {showMember && <Th className="hidden md:table-cell">Member</Th>}
            <Th className="hidden sm:table-cell">Placed</Th>
            <Th>Status</Th>
            <Th className="text-right">
              <span className="sr-only">Actions</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {holds.map((h) => (
            <tr key={h.id}>
              <Td>
                <Link to={`/books/${h.bookId}`} className="flex min-w-48 items-center gap-3">
                  <span className="w-8 shrink-0">
                    <BookCover title={h.bookTitle} coverUrl={h.coverUrl} size="sm" />
                  </span>
                  <span className="min-w-0">
                    <span className="block max-w-64 truncate font-medium text-slate-900 hover:text-indigo-600 dark:text-slate-100">{h.bookTitle}</span>
                    <span className="block truncate text-xs text-slate-400">{h.bookAuthors}</span>
                  </span>
                </Link>
              </Td>
              {showMember && (
                <Td className="hidden md:table-cell">
                  <Link to={`/members/${h.memberId}`} className="hover:text-indigo-600">
                    <span className="block font-medium">{h.memberName}</span>
                    <span className="block font-mono text-[11px] text-slate-400">{h.memberCard}</span>
                  </Link>
                </Td>
              )}
              <Td className="hidden whitespace-nowrap sm:table-cell">{formatRelative(h.placedAt)}</Td>
              <Td>
                <div className="flex flex-col items-start gap-1">
                  <HoldStatusBadge status={h.status} position={h.position} />
                  {h.status === 'READY' && h.expiresAt && (
                    <span className="text-[11px] text-slate-500">
                      Pick up by {formatDate(h.expiresAt)}
                      {h.copyBarcode && <span className="font-mono"> · {h.copyBarcode}</span>}
                    </span>
                  )}
                </div>
              </Td>
              <Td className="text-right">
                {(h.status === 'WAITING' || h.status === 'READY') && (
                  <div className="flex items-center justify-end gap-1.5">
                    {staffActions && h.status === 'READY' && (
                      <Button size="sm" loading={busyId === h.id} onClick={() => checkout(h)}>
                        <BookOpenCheck className="size-3.5" /> Lend
                      </Button>
                    )}
                    {staffActions && h.status === 'WAITING' && h.position === 1 && (
                      <Button
                        size="sm"
                        variant="outline"
                        loading={busyId === h.id}
                        onClick={() => shelve(h)}
                        title="Put a free copy on the hold shelf for this member"
                      >
                        <BookmarkCheck className="size-3.5" /> Shelve
                      </Button>
                    )}
                    {staffActions ? (
                      <Button size="sm" variant="ghost" onClick={() => setCancelling(h)}>
                        Cancel
                      </Button>
                    ) : (
                      <ConfirmButton
                        size="sm"
                        variant="ghost"
                        title="Cancel this hold?"
                        message={`The hold on “${h.bookTitle}”${showMember ? ` for ${h.memberName}` : ''} will be cancelled.`}
                        confirmLabel="Cancel hold"
                        onConfirm={async () => {
                          try {
                            await holdsApi.cancel(h.id)
                            toast.success('Hold cancelled')
                            refresh()
                          } catch (e) {
                            toast.error(e)
                          }
                        }}
                      >
                        Cancel
                      </ConfirmButton>
                    )}
                  </div>
                )}
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
      {cancelling && <CancelHoldModal hold={cancelling} onClose={() => setCancelling(null)} onDone={refresh} />}
    </>
  )
}

/** Staff cancel a hold with an optional reason, which is sent to the member and kept in the activity log. */
function CancelHoldModal({ hold, onClose, onDone }: { hold: Hold; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    try {
      await holdsApi.cancelWithReason(hold.id, reason.trim())
      toast.success(`Cancelled ${hold.memberName}'s hold on “${hold.bookTitle}”`)
      onDone()
      onClose()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Cancel this hold?"
      description={`${hold.memberName}'s hold on “${hold.bookTitle}” will be cancelled and they'll get a notice.${hold.status === 'READY' ? ' The copy goes to the next person waiting, or back on the shelf.' : ''}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Keep hold
          </Button>
          <Button variant="danger" loading={busy} onClick={submit}>
            Cancel hold
          </Button>
        </>
      }
    >
      <Field label="Reason" hint="Optional. The member sees it in their notice.">
        {(id) => <Textarea id={id} rows={3} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
    </Modal>
  )
}
