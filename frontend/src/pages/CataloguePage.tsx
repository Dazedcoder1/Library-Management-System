import { usePreferences } from '../hooks/preferences'
import { ScanButton } from '../components/ScanButton'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Grid2x2, LayoutList, Plus, Search, SlidersHorizontal, Upload, X } from 'lucide-react'
import { booksApi, type BookQuery } from '../api/endpoints'
import type { BookSummary, ImportResult } from '../api/types'
import { errorMessage } from '../api/client'
import { useAuth } from '../hooks/auth'
import { useToast } from '../hooks/toast'
import { useDebounce } from '../hooks/useDebounce'
import { LANGUAGES, SORTS } from '../lib/constants'
import { cn } from '../lib/cn'
import { BookCover } from '../components/BookCover'
import { PriceBadge } from '../components/BookTile'
import { StarRating } from '../components/StarRating'
import { Pagination } from '../components/Pagination'
import { Modal } from '../components/Modal'
import { Badge, Button, Card, EmptyState, Input, PageHeader, Select, Skeleton } from '../components/ui'

const VIEW_KEY = 'shelfwise.catalogueView'

function Availability({ book }: { book: BookSummary }) {
  if (book.totalCopies === 0 && book.freeOnline) return <Badge tone="green">Read online</Badge>
  if (book.totalCopies === 0) return <Badge tone="gray">No copies</Badge>
  return book.availableCopies > 0 ? (
    <Badge tone="green">
      {book.availableCopies} of {book.totalCopies} available
    </Badge>
  ) : (
    <Badge tone="amber">All on loan</Badge>
  )
}

function AvailabilityDot({ book }: { book: BookSummary }) {
  const [label, dot] =
    book.totalCopies === 0 && book.freeOnline
      ? ['Read online', 'bg-emerald-500']
      : book.totalCopies === 0
      ? ['No copies', 'bg-slate-300 dark:bg-slate-600']
      : book.availableCopies > 0
        ? [`${book.availableCopies} of ${book.totalCopies} available`, 'bg-emerald-500']
        : ['All on loan', 'bg-amber-500']
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
      <span className={cn('size-1.5 rounded-full', dot)} aria-hidden />
      {label}
    </span>
  )
}

function BookCard({ book }: { book: BookSummary }) {
  return (
    <Link
      to={`/books/${book.id}`}
      className="group flex flex-col rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
    >
      <div className="relative transition duration-200 group-hover:-translate-y-1 group-hover:drop-shadow-xl">
        <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
        <PriceBadge book={book} className="absolute right-1.5 top-1.5" />
      </div>
      <div className="mt-3 min-w-0">
        <p className="line-clamp-2 text-sm font-semibold leading-snug text-slate-900 group-hover:text-indigo-600 dark:text-slate-100 dark:group-hover:text-indigo-300">
          {book.title}
        </p>
        <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{book.authors}</p>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <AvailabilityDot book={book} />
          {book.ratingCount > 0 && <StarRating value={book.averageRating} />}
        </div>
      </div>
    </Link>
  )
}

function BookRow({ book }: { book: BookSummary }) {
  return (
    <Link
      to={`/books/${book.id}`}
      className="flex gap-4 border-b border-slate-100 px-4 py-3 transition last:border-0 hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none dark:border-slate-800 dark:hover:bg-slate-800/50"
    >
      <div className="w-12 shrink-0">
        <BookCover title={book.title} coverUrl={book.coverUrl} size="sm" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-slate-900 dark:text-slate-100">{book.title}</p>
        <p className="truncate text-sm text-slate-500 dark:text-slate-400">
          {book.authors}
          {book.publishedYear ? ` · ${book.publishedYear}` : ''}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          {book.genre && <Badge tone="indigo">{book.genre}</Badge>}
          {book.ratingCount > 0 && <StarRating value={book.averageRating} />}
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end justify-center gap-1.5">
        <PriceBadge book={book} />
        <span className="hidden sm:block">
          <Availability book={book} />
        </span>
      </div>
    </Link>
  )
}

function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  // The file is checked first (nothing saved), then imported once staff have seen what would happen.
  const [check, setCheck] = useState<ImportResult | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const toast = useToast()
  const qc = useQueryClient()

  useEffect(() => {
    if (open) {
      setFile(null)
      setCheck(null)
      setResult(null)
    }
  }, [open])

  const choose = (f: File | null) => {
    setFile(f)
    setCheck(null)
    setResult(null)
  }

  const runCheck = async () => {
    if (!file) return
    setBusy(true)
    try {
      setCheck(await booksApi.importCsv(file, true))
    } catch (err) {
      toast.error(err)
    } finally {
      setBusy(false)
    }
  }

  const run = async () => {
    if (!file) return
    setBusy(true)
    try {
      const r = await booksApi.importCsv(file)
      setResult(r)
      setCheck(null)
      toast.success(`Imported ${r.imported} book${r.imported === 1 ? '' : 's'}`)
      void qc.invalidateQueries({ queryKey: ['books'] })
      void qc.invalidateQueries({ queryKey: ['copies'] })
    } catch (err) {
      toast.error(err)
    } finally {
      setBusy(false)
    }
  }

  const shown = result ?? check

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Import books from CSV"
      description="Columns: isbn, title, subtitle, authors, publisher, publishedYear, genre, language, pages, description, coverUrl, tags, copies"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {check && check.imported > 0 && !result ? (
            <Button onClick={run} loading={busy}>
              <Upload className="size-4" /> Import {check.imported} book{check.imported === 1 ? '' : 's'}
            </Button>
          ) : (
            <Button onClick={runCheck} loading={busy} disabled={!file || !!result}>
              Check the file
            </Button>
          )}
        </>
      }
    >
      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-200 px-4 py-8 text-center hover:border-indigo-300 dark:border-slate-700">
        <Upload className="size-6 text-indigo-500" />
        <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
          {file ? file.name : 'Choose a .csv file'}
        </span>
        <span className="text-xs text-slate-500">Tags are separated by semicolons. Rows without a title are skipped.</span>
        <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => choose(e.target.files?.[0] ?? null)} />
      </label>
      {shown && (
        <div className="mt-4 space-y-2 text-sm" role="status">
          <p className="text-slate-700 dark:text-slate-200">
            {shown.dryRun ? (
              shown.imported > 0 ? (
                <>
                  Nothing is saved yet. <b>{shown.imported}</b> {shown.imported === 1 ? 'book is' : 'books are'} ready to import
                  {shown.skipped > 0 && (
                    <>
                      , and <b>{shown.skipped}</b> {shown.skipped === 1 ? 'row' : 'rows'} would be skipped
                    </>
                  )}
                  .
                </>
              ) : (
                <>Nothing in this file can be imported. Fix the rows below and check it again.</>
              )
            ) : (
              <>
                Imported <b>{shown.imported}</b>, skipped <b>{shown.skipped}</b>.
              </>
            )}
          </p>
          {shown.errors.length > 0 && (
            <ul className="max-h-40 list-disc space-y-1 overflow-y-auto pl-5 text-xs text-rose-600 dark:text-rose-400">
              {shown.errors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  )
}

export function CataloguePage() {
  const { isStaff } = useAuth()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const { prefs, loaded: prefsLoaded } = usePreferences()
  const [view, setView] = useState<'grid' | 'list'>(() =>
    (typeof localStorage !== 'undefined' && localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'),
  )
  // Staff who haven't picked a view on this device start from the one in their preferences.
  useEffect(() => {
    if (isStaff && prefsLoaded && typeof localStorage !== 'undefined' && localStorage.getItem(VIEW_KEY) === null) setView(prefs.catalogueView)
  }, [isStaff, prefsLoaded, prefs.catalogueView])
  const [showFilters, setShowFilters] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [search, setSearch] = useState(params.get('q') ?? '')
  const debounced = useDebounce(search, 300)
  const firstRun = useRef(true)
  const lastPushed = useRef(params.get('q') ?? '')

  const get = (k: string) => params.get(k) ?? ''
  const update = (patch: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k)
      else next.set(k, v)
    }
    if (resetPage) next.delete('page')
    setParams(next, { replace: true })
  }

  // Keep the search box in sync with the URL (e.g. command palette navigation).
  const urlQ = params.get('q') ?? ''
  useEffect(() => {
    if (urlQ !== lastPushed.current) {
      lastPushed.current = urlQ
      setSearch(urlQ)
    }
  }, [urlQ])

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false
      return
    }
    if (urlQ !== debounced) {
      lastPushed.current = debounced
      update({ q: debounced })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced])

  const query: BookQuery = {
    q: get('q') || undefined,
    genre: get('genre') || undefined,
    language: get('language') || undefined,
    available: get('available') === 'true' ? true : undefined,
    paid: get('paid') === 'true' ? true : get('paid') === 'false' ? false : undefined,
    yearFrom: get('yearFrom') ? Number(get('yearFrom')) : undefined,
    yearTo: get('yearTo') ? Number(get('yearTo')) : undefined,
    sort: get('sort') || 'recent',
    page: Number(get('page') || 0),
    size: 24,
  }

  const books = useQuery({
    queryKey: ['books', 'list', query],
    queryFn: ({ signal }) => booksApi.list(query, signal),
    placeholderData: keepPreviousData,
  })
  const genres = useQuery({ queryKey: ['books', 'genres'], queryFn: booksApi.genres, staleTime: 5 * 60_000 })

  const activeFilters = ['genre', 'language', 'available', 'paid', 'yearFrom', 'yearTo'].filter((k) => get(k))

  const exportCsv = async () => {
    try {
      const res = await booksApi.exportCsv()
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `catalogue-${new Date().toISOString().slice(0, 10)}.csv`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  const setViewMode = (v: 'grid' | 'list') => {
    setView(v)
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {
      /* ignore */
    }
  }

  const filters = (
    <div className="space-y-5">
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Price</p>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800" role="group" aria-label="Price">
          {[
            { value: '', label: 'All' },
            { value: 'false', label: 'Free' },
            { value: 'true', label: 'Paid' },
          ].map((o) => (
            <button
              key={o.value}
              type="button"
              aria-pressed={get('paid') === o.value}
              onClick={() => update({ paid: o.value || null })}
              className={cn(
                'rounded-md py-1.5 text-sm font-medium transition',
                get('paid') === o.value
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white',
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Genre</p>
        <div className="flex max-h-72 flex-wrap gap-1.5 overflow-y-auto pr-1 lg:max-h-[22rem] lg:flex-col lg:flex-nowrap lg:gap-0.5">
          <button
            type="button"
            onClick={() => update({ genre: null })}
            className={cn(
              'rounded-lg px-2.5 py-1.5 text-left text-sm transition',
              !get('genre')
                ? 'bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800',
            )}
          >
            All genres
          </button>
          {genres.data?.map((g) => (
            <button
              key={g.genre}
              type="button"
              onClick={() => update({ genre: g.genre })}
              className={cn(
                'flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition',
                get('genre') === g.genre
                  ? 'bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800',
              )}
            >
              <span>{g.genre}</span>
              <span className="text-xs text-slate-400">{g.count}</span>
            </button>
          ))}
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
        <input
          type="checkbox"
          checked={get('available') === 'true'}
          onChange={(e) => update({ available: e.target.checked ? 'true' : null })}
          className="size-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
        />
        Available now
      </label>
      <div>
        <label htmlFor="lang" className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">
          Language
        </label>
        <Select id="lang" value={get('language')} onChange={(e) => update({ language: e.target.value })}>
          <option value="">Any language</option>
          {LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </Select>
      </div>
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Published</p>
        <div className="flex items-center gap-2">
          <Input
            type="number"
            inputMode="numeric"
            placeholder="From"
            aria-label="Published from year"
            value={get('yearFrom')}
            onChange={(e) => update({ yearFrom: e.target.value })}
          />
          <span className="text-slate-400">–</span>
          <Input
            type="number"
            inputMode="numeric"
            placeholder="To"
            aria-label="Published to year"
            value={get('yearTo')}
            onChange={(e) => update({ yearTo: e.target.value })}
          />
        </div>
      </div>
      {activeFilters.length > 0 && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => update({ genre: null, language: null, available: null, paid: null, yearFrom: null, yearTo: null })}
        >
          <X className="size-4" /> Clear filters
        </Button>
      )}
    </div>
  )

  const data = books.data

  return (
    <>
      <PageHeader
        title="Catalogue"
        description={data ? `${data.totalElements.toLocaleString()} titles` : 'Find your next read'}
        actions={
          isStaff && (
            <>
              <Button variant="outline" size="sm" onClick={exportCsv}>
                <Download className="size-4" /> Export
              </Button>
              <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                <Upload className="size-4" /> Import
              </Button>
              <Link to="/books/new">
                <Button size="sm">
                  <Plus className="size-4" /> Add book
                </Button>
              </Link>
            </>
          )
        }
      />

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input
            type="search"
            placeholder="Search by title, author, ISBN or tag"
            aria-label="Search the catalogue"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-2">
          <ScanButton label="Scan a book's barcode to find it" onScan={(code) => setSearch(code.replace(/[^0-9A-Za-z-]/g, ''))} />
          <Button variant="outline" className="lg:hidden" onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>
            <SlidersHorizontal className="size-4" /> Filters
            {activeFilters.length > 0 && <Badge tone="indigo">{activeFilters.length}</Badge>}
          </Button>
          <Select aria-label="Sort by" value={get('sort') || 'recent'} onChange={(e) => update({ sort: e.target.value })} className="w-44">
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
          <div className="flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700" role="group" aria-label="View">
            <button
              type="button"
              aria-pressed={view === 'grid'}
              aria-label="Grid view"
              onClick={() => setViewMode('grid')}
              className={cn('rounded-md p-1.5', view === 'grid' ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white' : 'text-slate-400')}
            >
              <Grid2x2 className="size-4" />
            </button>
            <button
              type="button"
              aria-pressed={view === 'list'}
              aria-label="List view"
              onClick={() => setViewMode('list')}
              className={cn('rounded-md p-1.5', view === 'list' ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white' : 'text-slate-400')}
            >
              <LayoutList className="size-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="flex gap-8">
        <aside className="hidden w-56 shrink-0 lg:block">{filters}</aside>
        <div className="min-w-0 flex-1">
          {showFilters && (
            <Card className="mb-5 p-4 lg:hidden">
              {filters}
            </Card>
          )}

          {books.isError && (
            <Card>
              <EmptyState title="Couldn't load the catalogue" description={errorMessage(books.error)} action={<Button onClick={() => books.refetch()}>Try again</Button>} />
            </Card>
          )}

          {books.isLoading && (
            <div className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={i}>
                  <Skeleton className="aspect-[2/3] w-full" />
                  <Skeleton className="mt-3 h-4 w-4/5" />
                  <Skeleton className="mt-2 h-3 w-1/2" />
                </div>
              ))}
            </div>
          )}

          {data && data.content.length === 0 && (
            <Card>
              <EmptyState
                icon={<Search className="size-5" />}
                title="No books match"
                description="Try a different search or clear some filters."
              />
            </Card>
          )}

          {data && data.content.length > 0 && (
            <div className={cn('transition-opacity', books.isFetching && books.isPlaceholderData && 'opacity-60')}>
              {view === 'grid' ? (
                <div className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
                  {data.content.map((b) => (
                    <BookCard key={b.id} book={b} />
                  ))}
                </div>
              ) : (
                <Card>
                  {data.content.map((b) => (
                    <BookRow key={b.id} book={b} />
                  ))}
                </Card>
              )}
              <div className="mt-6">
                <Pagination
                  page={data.page}
                  totalPages={data.totalPages}
                  totalElements={data.totalElements}
                  onChange={(p) => {
                    update({ page: String(p) }, false)
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
    </>
  )
}
