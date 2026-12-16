import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { BookOpenText, ShoppingBag, Store } from 'lucide-react'
import { booksApi } from '../api/endpoints'
import { BookTile } from '../components/BookTile'
import { Pagination } from '../components/Pagination'
import { Button, EmptyState, Select, Skeleton } from '../components/ui'
import { cn } from '../lib/cn'

const PAGE_SIZE = 24

const PAID_SORTS = [
  { value: 'price', label: 'Price: low to high' },
  { value: 'priceDesc', label: 'Price: high to low' },
  { value: 'popular', label: 'Most popular' },
  { value: 'rating', label: 'Top rated' },
  { value: 'newest', label: 'Newest' },
]

/** The library's shop window: every book that has a price, with its own filters. */
export function PaidBooksPage() {
  const [params, setParams] = useSearchParams()
  const genre = params.get('genre') ?? ''
  const sort = PAID_SORTS.some((s) => s.value === params.get('sort')) ? params.get('sort')! : 'popular'
  const page = Math.max(0, Number(params.get('page') ?? 0) || 0)

  const update = (patch: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k)
      else next.set(k, v)
    }
    if (resetPage) next.delete('page')
    setParams(next, { replace: true })
  }

  const query = {
    paid: true,
    genre: genre || undefined,
    sort,
    page,
    size: PAGE_SIZE,
  }
  const books = useQuery({
    queryKey: ['books', 'list', query],
    queryFn: () => booksApi.list(query),
  })
  // Genres among paid books only, so every chip leads somewhere.
  const all = useQuery({
    queryKey: ['books', 'list', { paid: true, page: 0, size: 200 }],
    queryFn: () => booksApi.list({ paid: true, page: 0, size: 200 }),
    staleTime: 5 * 60_000,
  })
  const genres = [...new Set((all.data?.content ?? []).map((b) => b.genre).filter((g): g is string => !!g))].sort()
  const total = all.data?.totalElements

  return (
    <div>
      <section className="animate-hero-in relative overflow-hidden rounded-3xl border border-amber-200/70 bg-gradient-to-br from-amber-50 via-white to-orange-50 px-6 py-8 sm:px-10 sm:py-10 dark:border-amber-500/20 dark:from-amber-500/10 dark:via-slate-900 dark:to-orange-500/10">
        <div className="pointer-events-none absolute -right-16 -top-20 size-72 rounded-full bg-amber-300/30 blur-3xl" aria-hidden />
        <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="max-w-2xl">
            <p className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
              <ShoppingBag className="size-3.5" /> Paid books
            </p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">Books to buy or borrow</h1>
            <p className="mt-2 text-slate-600 dark:text-slate-300">
              Newer titles that aren't free to read online. Borrow a print copy from the library, or buy your own from the shop link on each
              book.
            </p>
          </div>
          <div className="flex shrink-0 gap-3">
            <div className="rounded-2xl bg-white/80 px-5 py-3 text-center shadow-sm ring-1 ring-amber-200/70 dark:bg-slate-900/70 dark:ring-amber-500/20">
              <p className="text-2xl font-semibold text-slate-900 dark:text-white">{total ?? '–'}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">paid titles</p>
            </div>
            <Link
              to="/catalogue?paid=false"
              className="flex flex-col items-center justify-center rounded-2xl bg-white/80 px-5 py-3 text-center shadow-sm ring-1 ring-emerald-200/70 transition hover:-translate-y-0.5 dark:bg-slate-900/70 dark:ring-emerald-500/20"
            >
              <BookOpenText className="size-5 text-emerald-600 dark:text-emerald-400" />
              <p className="mt-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">Free books</p>
            </Link>
          </div>
        </div>
      </section>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="relative -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden"
          role="group"
          aria-label="Genre"
        >
          {['', ...genres].map((g) => (
            <button
              key={g || 'all'}
              type="button"
              aria-pressed={genre === g}
              onClick={() => update({ genre: g || null })}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium transition',
                genre === g
                  ? 'border-amber-500 bg-amber-500 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-white',
              )}
            >
              {g || 'All genres'}
            </button>
          ))}
        </div>
        <label className="flex shrink-0 items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
          Sort
          <Select value={sort} onChange={(e) => update({ sort: e.target.value })} className="w-48">
            {PAID_SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
        </label>
      </div>

      {books.isError ? (
        <EmptyState
          icon={<Store className="size-5" />}
          title="Couldn't load paid books"
          description="Check your connection and try again."
        />
      ) : books.data && books.data.content.length === 0 ? (
        <EmptyState
          className="mt-6 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700"
          icon={<Store className="size-5" />}
          title={genre ? `No paid books in ${genre}` : 'No paid books yet'}
          description={genre ? 'Try another genre.' : 'Staff can add a price and a shop link to any book from its edit page.'}
          action={
            genre ? (
              <Button variant="outline" onClick={() => update({ genre: null })}>
                Show all genres
              </Button>
            ) : (
              <Link to="/catalogue">
                <Button variant="outline">Browse free books</Button>
              </Link>
            )
          }
        />
      ) : (
        <>
          <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {books.data
              ? books.data.content.map((b, i) => (
                  <BookTile
                    key={b.id}
                    book={b}
                    rating
                    className="animate-fade-up"
                    style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }}
                  />
                ))
              : Array.from({ length: 12 }).map((_, i) => (
                  <div key={i}>
                    <Skeleton className="aspect-[2/3] w-full" />
                    <Skeleton className="mt-2.5 h-4 w-4/5" />
                    <Skeleton className="mt-1 h-3 w-1/2" />
                  </div>
                ))}
          </div>
          {books.data && (
            <div className="mt-6">
              <Pagination
                page={books.data.page}
                totalPages={books.data.totalPages}
                totalElements={books.data.totalElements}
                onChange={(p) => {
                  update({ page: p ? String(p) : null }, false)
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
              />
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default PaidBooksPage
