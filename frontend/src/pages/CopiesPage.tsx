import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, BookCheck, BookCopy, Download, History, Layers, Search, ShieldAlert, Wrench, X } from 'lucide-react'
import { booksApi, inventoryApi, type CopyQuery } from '../api/endpoints'
import type { BulkCopyChange, CopyCondition, CopyStatus, InventoryCopy } from '../api/types'
import { errorMessage } from '../api/client'
import { useToast } from '../hooks/toast'
import { useDebounce } from '../hooks/useDebounce'
import { formatDate } from '../lib/format'
import { Modal } from '../components/Modal'
import { Pagination } from '../components/Pagination'
import { StatCard } from '../components/StatCard'
import { CONDITION_LABEL, CopyStatusBadge } from '../components/StatusBadge'
import { ScanButton } from '../components/ScanButton'
import { Badge, Button, Card, EmptyState, Field, Input, PageHeader, Select, Skeleton, Table, Td, Th } from '../components/ui'

const STATUS_LABEL: Record<CopyStatus, string> = {
  AVAILABLE: 'Available',
  ON_LOAN: 'On loan',
  ON_HOLD_SHELF: 'On hold shelf',
  DAMAGED: 'Damaged',
  LOST: 'Lost',
  WITHDRAWN: 'Withdrawn',
}
const SORTS: [string, string][] = [
  ['title', 'Title A to Z'],
  ['barcode', 'Barcode'],
  ['shelf', 'Shelf'],
  ['status', 'Status'],
  ['newest', 'Newest added'],
  ['oldest', 'Oldest added'],
]
const FILTER_KEYS = ['q', 'status', 'condition', 'shelf', 'genre', 'sort'] as const

function CopyHistory({ copy, onClose }: { copy: InventoryCopy; onClose: () => void }) {
  const history = useQuery({ queryKey: ['copies', 'history', copy.id], queryFn: () => inventoryApi.history(copy.id) })
  return (
    <Modal open onClose={onClose} title={`Lending history of ${copy.barcode}`} description={copy.bookTitle} size="lg">
      {history.isLoading && <Skeleton className="h-24" />}
      {history.isError && <p className="text-sm text-rose-600">{errorMessage(history.error)}</p>}
      {history.data && history.data.length === 0 && <p className="text-sm text-slate-500">This copy hasn't been lent yet.</p>}
      {history.data && history.data.length > 0 && (
        <Table>
          <thead>
            <tr>
              <Th>Member</Th>
              <Th>Out</Th>
              <Th>Due</Th>
              <Th>Back</Th>
            </tr>
          </thead>
          <tbody>
            {history.data.map((l) => (
              <tr key={l.id}>
                <Td>
                  <Link to={`/members/${l.memberId}`} className="font-medium hover:text-indigo-600">
                    {l.memberName}
                  </Link>
                  <span className="block font-mono text-xs text-slate-500">{l.memberCard}</span>
                </Td>
                <Td className="whitespace-nowrap">{formatDate(l.checkedOutAt)}</Td>
                <Td className="whitespace-nowrap">{formatDate(l.dueAt)}</Td>
                <Td className="whitespace-nowrap">
                  {l.status === 'LOST' ? (
                    <Badge tone="red">Lost</Badge>
                  ) : l.returnedAt ? (
                    <>
                      {formatDate(l.returnedAt)}
                      {l.returnCondition === 'DAMAGED' && (
                        <Badge tone="amber" className="ml-1">
                          Damaged
                        </Badge>
                      )}
                    </>
                  ) : (
                    <Badge tone="blue">On loan</Badge>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Modal>
  )
}

type BulkKind = 'shelf' | 'condition' | 'status'

/** One change for every selected copy, checked on the server before anything is saved. */
function BulkDialog({ kind, ids, onClose, onDone }: { kind: BulkKind; ids: number[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [shelf, setShelf] = useState('')
  const [clear, setClear] = useState(false)
  const [condition, setCondition] = useState<CopyCondition>('GOOD')
  const [status, setStatus] = useState<'AVAILABLE' | 'DAMAGED' | 'WITHDRAWN'>('WITHDRAWN')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const n = ids.length
  const copies = `${n} ${n === 1 ? 'copy' : 'copies'}`

  const submit = async () => {
    const body: BulkCopyChange = { ids }
    if (kind === 'shelf') {
      if (clear) body.clearShelf = true
      else if (shelf.trim()) body.shelfLocation = shelf.trim()
      else return setError('Type a shelf, or choose to clear it.')
    }
    if (kind === 'condition') body.condition = condition
    if (kind === 'status') body.status = status
    setBusy(true)
    setError(null)
    try {
      const r = await inventoryApi.bulk(body)
      toast.success(`Updated ${r.updated} ${r.updated === 1 ? 'copy' : 'copies'}`)
      onDone()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const title = kind === 'shelf' ? `Move ${copies}` : kind === 'condition' ? `Set the condition of ${copies}` : `Change the status of ${copies}`
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      description="Every selected copy is checked first. If one can't take the change, nothing is changed."
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={busy}>
            Update {copies}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {kind === 'shelf' && (
          <>
            <Field label="New shelf">
              {(id) => <Input id={id} value={shelf} disabled={clear} onChange={(e) => setShelf(e.target.value)} placeholder="e.g. A-12" maxLength={60} />}
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={clear} onChange={(e) => setClear(e.target.checked)} /> Clear the shelf instead
            </label>
          </>
        )}
        {kind === 'condition' && (
          <Field label="Condition" hint="How worn the copies are. It doesn't change whether they can be lent.">
            {(id) => (
              <Select id={id} value={condition} onChange={(e) => setCondition(e.target.value as CopyCondition)}>
                {Object.entries(CONDITION_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        {kind === 'status' && (
          <Field label="Status" hint="Copies on loan can't be changed here. Return them at the desk first.">
            {(id) => (
              <Select id={id} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
                <option value="WITHDRAWN">Withdrawn (taken out of the collection)</option>
                <option value="DAMAGED">Damaged (kept, but not lent)</option>
                <option value="AVAILABLE">Available (back on the shelf)</option>
              </Select>
            )}
          </Field>
        )}
        {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{error}</p>}
      </div>
    </Modal>
  )
}

/** Every physical copy in the library, apart from the catalogue's titles, with changes for many copies at once. */
export default function CopiesPage() {
  const toast = useToast()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const get = (k: string) => params.get(k) ?? ''
  const [q, setQ] = useState(() => get('q'))
  const debouncedQ = useDebounce(q.trim(), 300)
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [bulk, setBulk] = useState<BulkKind | null>(null)
  const [history, setHistory] = useState<InventoryCopy | null>(null)

  const setFilter = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    setParams(next, { replace: true })
  }
  useEffect(() => {
    if (debouncedQ !== get('q')) setFilter('q', debouncedQ)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ])

  const query: CopyQuery = useMemo(
    () => ({
      q: get('q') || undefined,
      status: get('status') as CopyStatus | '',
      condition: get('condition') as CopyCondition | '',
      shelf: get('shelf') || undefined,
      genre: get('genre') || undefined,
      sort: get('sort') || 'title',
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [params],
  )
  useEffect(() => {
    setPage(0)
    setSelected(new Set())
  }, [query])

  const summary = useQuery({ queryKey: ['copies', 'summary'], queryFn: inventoryApi.summary })
  const copies = useQuery({
    queryKey: ['copies', 'list', query, page],
    queryFn: ({ signal }) => inventoryApi.copies({ ...query, page, size: 25 }, signal),
    placeholderData: keepPreviousData,
  })
  const genres = useQuery({ queryKey: ['books', 'genres'], queryFn: booksApi.genres, staleTime: 5 * 60_000 })

  const rows = copies.data?.content ?? []
  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.id))
  const toggle = (id: number) =>
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const togglePage = () =>
    setSelected((s) => {
      const next = new Set(s)
      rows.forEach((r) => (allOnPage ? next.delete(r.id) : next.add(r.id)))
      return next
    })

  const exportCsv = async () => {
    try {
      const res = await inventoryApi.exportCsv(query)
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = `copies-${new Date().toISOString().slice(0, 10)}.csv`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  const s = summary.data
  const filtered = FILTER_KEYS.some((k) => k !== 'sort' && get(k))

  return (
    <>
      <PageHeader
        title="Manage copies"
        description="Every physical copy on the shelves, apart from the catalogue's titles."
        actions={
          <Button variant="outline" size="sm" onClick={exportCsv}>
            <Download className="size-4" /> Export {filtered ? 'these copies' : 'all copies'}
          </Button>
        }
      />

      <section aria-label="Inventory overview" className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Titles in the catalogue" value={s ? s.titles.toLocaleString() : '…'} icon={<Layers className="size-5" />} hint="Catalogue records" />
        <StatCard
          label="Physical copies"
          value={s ? s.copies.toLocaleString() : '…'}
          icon={<BookCopy className="size-5" />}
          tone="violet"
          hint="Every copy, any status"
        />
        <StatCard
          label="Available"
          value={s ? s.byStatus.AVAILABLE.toLocaleString() : '…'}
          icon={<BookCheck className="size-5" />}
          tone="green"
          hint="On the shelf to lend"
        />
        <StatCard
          label="On loan or held"
          value={s ? (s.byStatus.ON_LOAN + s.byStatus.ON_HOLD_SHELF).toLocaleString() : '…'}
          icon={<BookCopy className="size-5" />}
          tone="blue"
          hint={s ? `${s.byStatus.ON_LOAN} out, ${s.byStatus.ON_HOLD_SHELF} waiting for pickup` : undefined}
        />
        <StatCard
          label="Damaged"
          value={s ? s.byStatus.DAMAGED.toLocaleString() : '…'}
          icon={<Wrench className="size-5" />}
          tone="amber"
          hint="Kept, not lent"
        />
        <StatCard label="Lost" value={s ? s.byStatus.LOST.toLocaleString() : '…'} icon={<ShieldAlert className="size-5" />} tone="red" />
        <StatCard
          label="Withdrawn"
          value={s ? s.byStatus.WITHDRAWN.toLocaleString() : '…'}
          icon={<Archive className="size-5" />}
          tone="indigo"
          hint="Out of the collection"
        />
        <StatCard
          label="Worn copies"
          value={s ? s.byCondition.POOR.toLocaleString() : '…'}
          icon={<Wrench className="size-5" />}
          tone="amber"
          hint={s ? `In poor condition; ${s.byCondition.FAIR} fair` : undefined}
        />
      </section>

      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input
                type="search"
                aria-label="Search copies"
                placeholder="Barcode, title, author or ISBN"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className="pl-9"
              />
            </div>
            <ScanButton label="Scan a copy's barcode" expect="copy" onScan={(code) => setQ(code.toUpperCase())} />
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            <Select aria-label="Status" value={get('status')} onChange={(e) => setFilter('status', e.target.value)}>
              <option value="">Any status</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
            <Select aria-label="Condition" value={get('condition')} onChange={(e) => setFilter('condition', e.target.value)}>
              <option value="">Any condition</option>
              {Object.entries(CONDITION_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
            <Select aria-label="Genre" value={get('genre')} onChange={(e) => setFilter('genre', e.target.value)}>
              <option value="">Any genre</option>
              {genres.data?.map((g) => (
                <option key={g.genre} value={g.genre}>
                  {g.genre}
                </option>
              ))}
            </Select>
            <Input
              aria-label="Shelf"
              placeholder="Shelf"
              defaultValue={get('shelf')}
              onBlur={(e) => setFilter('shelf', e.target.value.trim())}
              onKeyDown={(e) => e.key === 'Enter' && setFilter('shelf', e.currentTarget.value.trim())}
            />
            <Select
              aria-label="Sort copies"
              value={get('sort') || 'title'}
              onChange={(e) => setFilter('sort', e.target.value === 'title' ? '' : e.target.value)}
            >
              {SORTS.map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </div>
          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => {
                setQ('')
                setParams(new URLSearchParams(get('sort') ? { sort: get('sort') } : {}), { replace: true })
              }}
            >
              <X className="size-4" /> Clear filters
            </Button>
          )}
        </div>

        {selected.size > 0 && (
          <div
            role="region"
            aria-label="Selected copies"
            className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-indigo-50/60 px-5 py-3 text-sm dark:border-slate-800 dark:bg-indigo-500/10"
          >
            <span className="font-medium">
              {selected.size} {selected.size === 1 ? 'copy' : 'copies'} selected
            </span>
            <Button size="sm" variant="outline" onClick={() => setBulk('shelf')}>
              Move to shelf
            </Button>
            <Button size="sm" variant="outline" onClick={() => setBulk('condition')}>
              Set condition
            </Button>
            <Button size="sm" variant="outline" onClick={() => setBulk('status')}>
              Change status
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
              Clear selection
            </Button>
          </div>
        )}

        {copies.isLoading && (
          <div className="space-y-2 p-5">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        )}
        {copies.isError && <EmptyState title="Couldn't load copies" description={errorMessage(copies.error)} />}
        {copies.data && rows.length === 0 && (
          <EmptyState title="No copies found" description={filtered ? 'Try other filters.' : 'Add copies from a book page.'} />
        )}
        {copies.data && rows.length > 0 && (
          <>
            <Table>
              <thead>
                <tr>
                  <Th className="w-10">
                    <input type="checkbox" aria-label="Select every copy on this page" checked={allOnPage} onChange={togglePage} />
                  </Th>
                  <Th>Copy</Th>
                  <Th className="hidden md:table-cell">Shelf</Th>
                  <Th>Status</Th>
                  <Th className="hidden sm:table-cell">Condition</Th>
                  <Th className="hidden lg:table-cell">Added</Th>
                  <Th className="hidden text-center lg:table-cell">Lent</Th>
                  <Th>
                    <span className="sr-only">History</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                    <Td>
                      <input type="checkbox" aria-label={`Select ${c.barcode}`} checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
                    </Td>
                    <Td>
                      <Link to={`/books/${c.bookId}`} className="font-medium text-slate-900 hover:text-indigo-600 dark:text-white">
                        {c.bookTitle}
                      </Link>
                      <span className="block truncate text-xs text-slate-500">
                        <span className="font-mono">{c.barcode}</span> · {c.bookAuthors}
                      </span>
                    </Td>
                    <Td className="hidden font-mono text-xs md:table-cell">{c.shelfLocation ?? '—'}</Td>
                    <Td>
                      <CopyStatusBadge status={c.status} />
                      {c.dueAt && <span className="block text-xs text-slate-500">Due {formatDate(c.dueAt)}</span>}
                    </Td>
                    <Td className="hidden sm:table-cell">{CONDITION_LABEL[c.condition]}</Td>
                    <Td className="hidden whitespace-nowrap lg:table-cell">{formatDate(c.acquiredAt)}</Td>
                    <Td className="hidden text-center lg:table-cell">{c.loanCount}</Td>
                    <Td>
                      <Button size="sm" variant="ghost" aria-label={`Lending history of ${c.barcode}`} title="Lending history" onClick={() => setHistory(c)}>
                        <History className="size-4" />
                      </Button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <div className="px-4">
              <Pagination page={copies.data.page} totalPages={copies.data.totalPages} totalElements={copies.data.totalElements} onChange={setPage} />
            </div>
          </>
        )}
      </Card>

      {bulk && (
        <BulkDialog
          kind={bulk}
          ids={[...selected]}
          onClose={() => setBulk(null)}
          onDone={() => {
            setBulk(null)
            setSelected(new Set())
            void qc.invalidateQueries({ queryKey: ['copies'] })
            void qc.invalidateQueries({ queryKey: ['books'] })
          }}
        />
      )}
      {history && <CopyHistory copy={history} onClose={() => setHistory(null)} />}
    </>
  )
}
