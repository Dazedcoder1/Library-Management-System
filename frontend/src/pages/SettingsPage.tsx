import { useEffect, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { settingsApi } from '../api/endpoints'
import type { Settings } from '../api/types'
import { ApiError } from '../api/client'
import { useToast } from '../hooks/toast'
import { formatMoney } from '../lib/format'
import { Button, Card, CardHeader, Field, Input, PageHeader, Select, Skeleton, Textarea } from '../components/ui'
import { Toggle } from '../components/Toggle'

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'SGD', 'AED', 'BDT']

type NumKey = Exclude<keyof Settings, 'libraryName' | 'currency' | 'announcement' | 'allowRegistration' | 'readerEnabled'>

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

export default function SettingsPage({ embedded = false }: { embedded?: boolean }) {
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
        {!embedded && <PageHeader title="Settings" />}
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
      {!embedded && <PageHeader title="Settings" description="Library-wide rules. Changes apply to new loans and fines." />}
      <form onSubmit={submit} className="space-y-6" noValidate>
        <Card>
          <CardHeader title="General" />
          <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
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
        <Card>
          <CardHeader title="Members and reading" description="What visitors and members can do on the website." />
          <div className="space-y-4 p-5">
            <Field label="Announcement" hint="Shown at the top of every page. Leave empty to hide it." error={errors.announcement}>
              {(id) => (
                <Textarea
                  id={id}
                  rows={2}
                  maxLength={500}
                  value={form.announcement ?? ''}
                  placeholder="The library is closed on Monday for a public holiday."
                  onChange={(e) => setForm({ ...form, announcement: e.target.value })}
                />
              )}
            </Field>
            <Toggle
              checked={form.allowRegistration !== false}
              onChange={(on) => setForm({ ...form, allowRegistration: on })}
              label="Let people sign up on the website"
              description="When this is off, only staff can create accounts."
            />
            <Toggle
              checked={form.readerEnabled !== false}
              onChange={(on) => setForm({ ...form, readerEnabled: on })}
              label="Let members read free books online"
              description="Shows a Read now button on books from Project Gutenberg."
            />
          </div>
        </Card>
        {sections.map((section) => (
          <Card key={section.title}>
            <CardHeader title={section.title} description={section.description} />
            <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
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
