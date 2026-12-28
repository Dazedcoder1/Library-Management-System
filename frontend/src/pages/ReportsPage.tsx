import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { BarChart3, BookCopy, Download, Printer, Receipt, Users } from 'lucide-react'
import { reportsApi } from '../api/endpoints'
import { errorMessage } from '../api/client'
import type { Report, ReportCell, ReportColumn, ReportGroup, ReportKind, ReportTable } from '../api/types'
import { useToast } from '../hooks/toast'
import { useMoney, useSettings } from '../hooks/settings'
import { formatDate, formatDateTime } from '../lib/format'
import { RANGE_PRESETS, presetRange, rangeProblem, type RangePreset } from '../lib/dateRange'
import { usePrintReceipt } from '../components/Receipt'
import { StatCard } from '../components/StatCard'
import { Button, Card, EmptyState, Field, Input, PageHeader, Select, Skeleton, Table, Tabs, Td, Th } from '../components/ui'

const KINDS: { value: ReportKind; label: string; icon: typeof BarChart3; about: string }[] = [
  { value: 'circulation', label: 'Circulation', icon: BarChart3, about: 'Checkouts, returns, renewals, overdue loans and the most borrowed books.' },
  {
    value: 'inventory',
    label: 'Inventory',
    icon: BookCopy,
    about: 'Titles and physical copies by status and condition, collection growth and books nobody borrowed.',
  },
  {
    value: 'members',
    label: 'Members',
    icon: Users,
    about: 'Membership, new members, borrowing activity and late returns. Members appear only by library card.',
  },
  { value: 'financial', label: 'Money', icon: Receipt, about: 'Fines charged, collected and waived, what is owed now, and every payment taken.' },
]

const GROUPS: { value: '' | ReportGroup; label: string }[] = [
  { value: '', label: 'Group automatically' },
  { value: 'day', label: 'By day' },
  { value: 'week', label: 'By week' },
  { value: 'month', label: 'By month' },
]

/** A calendar day (yyyy-mm-dd) as the reader's own date, without shifting it across time zones. */
function dayText(day: string, month = false) {
  const [y, m, d] = day.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  return month
    ? date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
    : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

function useCellText(report: Report | undefined) {
  const money = useMoney()
  return (value: ReportCell, col: ReportColumn) => {
    if (value === null || value === undefined || value === '') return '–'
    switch (col.kind) {
      case 'money':
        return money(Number(value))
      case 'percent':
        return `${value}%`
      case 'number':
        return Number(value).toLocaleString()
      case 'date':
        return /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? dayText(String(value), col.key === 'period' && report?.group === 'month') : formatDate(String(value))
      case 'datetime':
        return formatDateTime(String(value))
      default:
        return String(value)
    }
  }
}

function ReportTableView({
  table,
  text,
  onExport,
  exporting,
}: {
  table: ReportTable
  text: (v: ReportCell, c: ReportColumn) => string
  onExport?: () => void
  exporting?: boolean
}) {
  const numeric = (c: ReportColumn) => c.kind !== 'text' && c.kind !== 'date' && c.kind !== 'datetime'
  return (
    <Card>
      <section aria-label={table.title}>
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="font-semibold text-slate-900 dark:text-white">{table.title}</h2>
            {table.note && <p className="mt-0.5 text-xs text-slate-500">{table.note}</p>}
          </div>
          {onExport && (
            <Button size="sm" variant="outline" onClick={onExport} loading={exporting} aria-label={`Download ${table.title} as CSV`}>
              <Download className="size-3.5" /> CSV
            </Button>
          )}
        </div>
        {table.rows.length === 0 ? (
          <EmptyState title="Nothing to show for these dates" />
        ) : (
          <div className="max-h-[28rem] overflow-auto">
            <Table>
              <thead>
                <tr>
                  {table.columns.map((c) => (
                    <Th key={c.key} className={numeric(c) ? 'text-right' : undefined}>
                      {c.label}
                    </Th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r, i) => (
                  <tr key={i}>
                    {table.columns.map((c) => (
                      <Td key={c.key} className={numeric(c) ? 'whitespace-nowrap text-right tabular-nums' : undefined}>
                        {text(r[c.key] ?? null, c)}
                      </Td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </section>
    </Card>
  )
}

/** The report as it goes to the printer: plain black text, every table in full. */
function PrintedReport({ report, text }: { report: Report; text: (v: ReportCell, c: ReportColumn) => string }) {
  const settings = useSettings()
  const money = useMoney()
  return (
    <div className="mx-auto max-w-3xl bg-white p-4 text-[11px] text-black" data-testid="printed-report">
      <p className="text-base font-bold">{settings.libraryName}</p>
      <p className="font-semibold">
        {report.title} report, {dayText(report.from)} to {dayText(report.to)}
      </p>
      <p className="mb-3">Printed {formatDateTime(new Date().toISOString())}</p>
      <dl className="mb-3 grid grid-cols-3 gap-2">
        {report.figures.map((f) => (
          <div key={f.label} className="border border-black/30 p-1.5">
            <dt>{f.label}</dt>
            <dd className="font-bold">{f.kind === 'money' ? money(f.value) : f.value.toLocaleString()}</dd>
          </div>
        ))}
      </dl>
      {report.tables.map((t) => (
        <section key={t.key} className="mb-3 break-inside-avoid">
          <p className="font-bold">{t.title}</p>
          <table className="w-full border-collapse">
            <thead>
              <tr>
                {t.columns.map((c) => (
                  <th key={c.key} className="border-b border-black py-0.5 pr-2 text-left">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.rows.map((r, i) => (
                <tr key={i}>
                  {t.columns.map((c) => (
                    <td key={c.key} className="border-b border-black/20 py-0.5 pr-2">
                      {text(r[c.key] ?? null, c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {t.rows.length === 0 && <p>Nothing for these dates.</p>}
        </section>
      ))}
    </div>
  )
}

export default function ReportsPage() {
  const toast = useToast()
  const money = useMoney()
  const [params, setParams] = useSearchParams()
  const kind = (KINDS.some((k) => k.value === params.get('report')) ? params.get('report') : 'circulation') as ReportKind
  const preset = (RANGE_PRESETS.some((p) => p.value === params.get('period')) ? params.get('period') : '30') as RangePreset
  const group = (GROUPS.some((g) => g.value === params.get('group')) ? params.get('group') : '') as '' | ReportGroup
  const [custom, setCustom] = useState(() => ({ from: params.get('from') ?? presetRange(30).from, to: params.get('to') ?? presetRange(30).to }))
  const [exporting, setExporting] = useState<string | null>(null)
  const { printing, print } = usePrintReceipt()

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    setParams(next, { replace: true })
  }

  const range = preset === 'custom' ? custom : presetRange(Number(preset))
  const problem = preset === 'custom' ? rangeProblem(custom.from, custom.to) : null
  const query = { ...range, group: group || undefined }
  const report = useQuery({
    queryKey: ['reports', kind, range.from, range.to, group],
    queryFn: () => reportsApi.get(kind, query),
    enabled: problem === null,
    placeholderData: keepPreviousData,
  })
  const text = useCellText(report.data)
  const r = report.data && report.data.kind === kind ? report.data : undefined

  const download = async (table: ReportTable) => {
    setExporting(table.key)
    try {
      const res = await reportsApi.exportCsv(kind, { ...query, table: table.key })
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = `${kind}-${table.key}-${range.from}-to-${range.to}.csv`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setExporting(null)
    }
  }

  const about = KINDS.find((k) => k.value === kind)!
  return (
    <>
      <PageHeader
        title="Reports"
        description="Circulation, inventory, members and money over the dates you pick. Download any table as CSV or print the whole report."
        actions={
          <Button size="sm" variant="outline" onClick={print} loading={printing} disabled={!r}>
            <Printer className="size-4" /> Print report
          </Button>
        }
      />

      <Card className="mb-6">
        <div className="space-y-3 px-5 py-4">
          <div className="overflow-x-auto">
            <Tabs
              value={kind}
              onChange={(v) => update({ report: v === 'circulation' ? null : v })}
              items={KINDS.map(({ value, label }) => ({ value, label }))}
            />
          </div>
          <p className="text-sm text-slate-500">{about.about}</p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <Field label="Dates" className="sm:w-48">
              {(id) => (
                <Select id={id} value={preset} onChange={(e) => update({ period: e.target.value === '30' ? null : e.target.value })}>
                  {RANGE_PRESETS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.value === 'custom' ? 'Pick dates' : `Last ${p.label}`}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {preset === 'custom' && (
              <>
                <Field label="From" className="sm:w-44">
                  {(id) => <Input id={id} type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} />}
                </Field>
                <Field label="To" className="sm:w-44">
                  {(id) => <Input id={id} type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />}
                </Field>
              </>
            )}
            <Field label="Rows" className="sm:w-48">
              {(id) => (
                <Select id={id} value={group} onChange={(e) => update({ group: e.target.value || null })}>
                  {GROUPS.map((g) => (
                    <option key={g.value} value={g.value}>
                      {g.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          {problem && <p className="text-sm text-rose-600">{problem}</p>}
        </div>
      </Card>

      {report.isError && <EmptyState title="Couldn't load this report" description={errorMessage(report.error)} />}
      {!r && !report.isError && !problem && (
        <div className="space-y-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-64" />
        </div>
      )}
      {r && (
        <div className="space-y-6">
          <section aria-label="Report figures" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {r.figures.map((f) => (
              <StatCard
                key={f.label}
                label={f.label}
                value={f.kind === 'money' ? money(f.value) : f.value}
                hint={f.hint ?? undefined}
                icon={<about.icon className="size-5" />}
              />
            ))}
          </section>
          <p className="text-xs text-slate-500">
            {dayText(r.from)} to {dayText(r.to)}, grouped by {r.group}, in the library's time zone. Made {formatDateTime(r.generatedAt)}.
          </p>
          {r.tables.map((t) => (
            <ReportTableView key={t.key} table={t} text={text} onExport={() => download(t)} exporting={exporting === t.key} />
          ))}
        </div>
      )}
      {printing &&
        r &&
        createPortal(
          <div id="receipt-print" aria-hidden>
            <PrintedReport report={r} text={text} />
          </div>,
          document.body,
        )}
    </>
  )
}
