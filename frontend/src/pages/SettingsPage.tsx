import { useEffect, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { settingsApi } from '../api/endpoints'
import type { Settings } from '../api/types'
import { ApiError } from '../api/client'
import { useToast } from '../hooks/toast'
import { formatMoney } from '../lib/format'
import { Button, Card, CardHeader, Field, Input, PageHeader, Select, Skeleton } from '../components/ui'

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'SGD', 'AED', 'BDT']

type NumKey = Exclude<keyof Settings, 'libraryName' | 'currency'>

const sections: { title: string; description: string; fields: { key: NumKey; label: string; hint?: string; money?: boolean; step?: string }[] }[] = [
  {
    title: 'Loans',
    description: 'How long members keep books and how often they can renew.',
    fields: [
      { key: 'loanDays', label: 'Loan period (days)' },
      { key: 'renewalDays', label: 'Days added per renewal' },
      { key: 'maxRenewals', label: 'Renewals allowed per loan' },
      { key: 'maxActiveLoans', label: 'Books a member can have at once' },
    ],
  },
  {
    title: 'Fines',
    description: 'Charges for late or lost books.',
    fields: [
      { key: 'finePerDay', label: 'Late fee per day', money: true, step: '0.01' },
      { key: 'maxFinePerLoan', label: 'Most a single late loan can cost', money: true, step: '0.01' },
      { key: 'lostItemFee', label: 'Lost item fee', money: true, step: '0.01' },
      { key: 'fineBlockThreshold', label: 'Unpaid fines that pause borrowing', hint: 'Set to 0 to never pause borrowing.', money: true, step: '0.01' },
    ],
  },
  {
    title: 'Holds',
    description: 'Reservations waiting on the hold shelf.',
    fields: [{ key: 'holdPickupDays', label: 'Days to collect a ready hold' }],
  },
]

export default function SettingsPage() {
  const toast = useToast()
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['settings'], queryFn: settingsApi.get })
  const [form, setForm] = useState<Settings | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (query.data) setForm(query.data)
  }, [query.data])

  if (!form) {
    return (
      <>
        <PageHeader title="Settings" />
        <Skeleton className="h-96" />
      </>
    )
  }

  const setNum = (k: NumKey) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value === '' ? 0 : Number(e.target.value) })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setErrors({})
    setBusy(true)
    try {
      const saved = await settingsApi.update(form)
      qc.setQueryData(['settings'], saved)
      toast.success('Settings saved')
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) setErrors(err.fieldErrors)
      toast.error(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader title="Settings" description="Library-wide rules. Changes apply to new loans and fines." />
      <form onSubmit={submit} className="space-y-6" noValidate>
        <Card>
          <CardHeader title="General" />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Library name" error={errors.libraryName}>
              {(id) => <Input id={id} value={form.libraryName} onChange={(e) => setForm({ ...form, libraryName: e.target.value })} />}
            </Field>
            <Field label="Currency" error={errors.currency} hint={`Shows as ${formatMoney(1234.5, form.currency)}`}>
              {(id) => (
                <Select id={id} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                  {[...new Set([...CURRENCIES, form.currency])].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        </Card>
        {sections.map((section) => (
          <Card key={section.title}>
            <CardHeader title={section.title} description={section.description} />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              {section.fields.map((f) => (
                <Field key={f.key} label={f.label} hint={f.hint ?? (f.money ? formatMoney(form[f.key], form.currency) : undefined)} error={errors[f.key]}>
                  {(id) => <Input id={id} type="number" min={0} step={f.step ?? '1'} value={form[f.key]} onChange={setNum(f.key)} />}
                </Field>
              ))}
            </div>
          </Card>
        ))}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => query.data && setForm(query.data)}>
            Reset
          </Button>
          <Button type="submit" loading={busy}>
            Save settings
          </Button>
        </div>
      </form>
    </>
  )
}
