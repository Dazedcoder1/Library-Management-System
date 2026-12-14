import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { finesApi, usersApi } from '../api/endpoints'
import type { FineReason, User } from '../api/types'
import { useToast } from '../hooks/toast'
import { useDebounce } from '../hooks/useDebounce'
import { Modal } from './Modal'
import { Button, Field, Input, Select } from './ui'

export function AddFineModal({ open, onClose, member }: { open: boolean; onClose: () => void; member?: User }) {
  const toast = useToast()
  const qc = useQueryClient()
  const [card, setCard] = useState('')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState<FineReason>('DAMAGE')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const debounced = useDebounce(card.trim(), 350)

  useEffect(() => {
    if (open) {
      setCard('')
      setAmount('')
      setReason('DAMAGE')
      setNote('')
    }
  }, [open])

  const lookup = useQuery({
    queryKey: ['users', 'by-card', debounced],
    queryFn: () => usersApi.byCard(debounced),
    enabled: open && !member && debounced.length >= 3,
    retry: false,
  })
  const target = member ?? lookup.data

  const submit = async () => {
    const value = Number(amount)
    if (!target) {
      toast.error('Find the member first')
      return
    }
    if (!Number.isFinite(value) || value <= 0) {
      toast.error('Enter an amount above zero')
      return
    }
    setBusy(true)
    try {
      await finesApi.create({ memberId: target.id, amount: value, reason, note: note.trim() || undefined })
      toast.success(`Fine added for ${target.fullName}`)
      for (const k of [['fines'], ['users'], ['dashboard']]) void qc.invalidateQueries({ queryKey: k })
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
      title="Add a fine"
      description={member ? `For ${member.fullName}` : 'Charge a member for damage or another reason.'}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={busy} disabled={!target}>
            Add fine
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!member && (
          <Field
            label="Library card number"
            error={lookup.isError ? 'No member has that card number' : undefined}
            hint={lookup.data ? `${lookup.data.fullName} · ${lookup.data.email}` : 'e.g. LIB-000123'}
          >
            {(id) => <Input id={id} className="font-mono" value={card} onChange={(e) => setCard(e.target.value.toUpperCase())} />}
          </Field>
        )}
        <Field label="Amount">
          {(id) => <Input id={id} type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />}
        </Field>
        <Field label="Reason">
          {(id) => (
            <Select id={id} value={reason} onChange={(e) => setReason(e.target.value as FineReason)}>
              <option value="DAMAGE">Damage</option>
              <option value="LOST">Lost item</option>
              <option value="OVERDUE">Overdue</option>
              <option value="OTHER">Other</option>
            </Select>
          )}
        </Field>
        <Field label="Note (optional)">
          {(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </div>
    </Modal>
  )
}
