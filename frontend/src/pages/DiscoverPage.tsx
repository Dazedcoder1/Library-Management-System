import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, BookOpenText, ChevronLeft, ChevronRight, Search, Shuffle, Sparkles } from 'lucide-react'
import { booksApi, readingApi, type BookQuery } from '../api/endpoints'
import type { BookSummary, Reading } from '../api/types'
import { useAuth } from '../hooks/auth'
import { useSettings } from '../hooks/settings'
import { cn } from '../lib/cn'
import { genreStyle } from '../lib/genres'
import { BookCover } from '../components/BookCover'
import { PriceBadge } from '../components/BookTile'
import { Button, Skeleton } from '../components/ui'
import { Reveal } from '../components/Reveal'

/** Genres that get their own shelf on the page, when the catalogue has them. */
const FEATURED_GENRES = ['Science Fiction', 'Mystery', 'Fantasy', 'Romance', 'Classics', 'Adventure', 'Poetry', 'History']

function ShelfBook({ book }: { book: BookSummary }) {
  return (
    <Link
      to={`/books/${book.id}`}
      className="group w-32 shrink-0 snap-start rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:w-36"
    >
      <div className="relative transition duration-200 group-hover:-translate-y-1 group-hover:drop-shadow-lg">
        <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
        <PriceBadge book={book} className="absolute right-1.5 top-1.5" />
      </div>
      <p className="mt-2 line-clamp-2 text-sm font-medium leading-snug text-slate-900 group-hover:text-indigo-600 dark:text-slate-100 dark:group-hover:text-indigo-300">
        {book.title}
      </p>
      <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{book.authors}</p>
    </Link>
  )
}

function Shelf({ title, query, href }: { title: string; query: BookQuery; href: string }) {
  const scroller = useRef<HTMLDivElement>(null)
  const books = useQuery({
    queryKey: ['books', 'list', { ...query, page: 0, size: 14 }],
    queryFn: () => booksApi.list({ ...query, page: 0, size: 14 }),
    staleTime: 60_000,
  })
  if (books.data && books.data.content.length === 0) return null

  const scroll = (dir: 1 | -1) => {
    const el = scroller.current
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' })
  }

  return (
    <Reveal as="section" className="mt-10" aria-label={title}>
      <div className="mb-3 flex items-end justify-between gap-4">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">{title}</h2>
        <div className="flex items-center gap-1">
          <Link to={href} className="mr-2 inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-300">
            See all <ArrowRight className="size-3.5" />
          </Link>
          <button
            type="button"
            onClick={() => scroll(-1)}
            aria-label={`Scroll ${title} left`}
            className="hidden rounded-full border border-slate-200 p-1.5 text-slate-500 hover:bg-white hover:text-slate-900 sm:block dark:border-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <ChevronLeft className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => scroll(1)}
            aria-label={`Scroll ${title} right`}
            className="hidden rounded-full border border-slate-200 p-1.5 text-slate-500 hover:bg-white hover:text-slate-900 sm:block dark:border-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>
      <div
        ref={scroller}
        className="relative -mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 [&::-webkit-scrollbar]:hidden"
      >
        {books.data
          ? books.data.content.map((b) => <ShelfBook key={b.id} book={b} />)
          : Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="w-32 shrink-0 sm:w-36">
                <Skeleton className="aspect-[2/3] w-full" />
                <Skeleton className="mt-2 h-4 w-4/5" />
              </div>
            ))}
      </div>
    </Reveal>
  )
}

function ContinueReading({ items }: { items: Reading[] }) {
  return (
    <Reveal as="section" className="mt-10" aria-label="Continue reading">
      <div className="mb-3 flex items-end justify-between">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">Continue reading</h2>
        <Link to="/shelf" className="inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-300">
          My shelf <ArrowRight className="size-3.5" />
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.slice(0, 3).map((r, i) => (
          <Link
            key={r.bookId}
            to={`/books/${r.bookId}/read`}
            style={{ animationDelay: `${i * 70}ms` }}
            className="animate-fade-up group flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-3 transition hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="w-14 shrink-0">
              <BookCover title={r.title} authors={r.authors} coverUrl={r.coverUrl} size="sm" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-900 group-hover:text-indigo-600 dark:text-white dark:group-hover:text-indigo-300">{r.title}</p>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">{r.authors}</p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div className="animate-grow-x h-full origin-left rounded-full bg-gradient-to-r from-indigo-500 to-violet-500" style={{ width: `${r.percent}%` }} />
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{Math.round(r.percent)}% read</p>
            </div>
            <BookOpenText className="size-5 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-indigo-500 dark:text-slate-600" />
          </Link>
        ))}
      </div>
    </Reveal>
  )
}

/** Picks the same book for everyone all day, and a new one tomorrow. */
function dayNumber() {
  return Math.floor(Date.now() / 86_400_000)
}

function BookOfTheDay() {
  const pool = useQuery({
    queryKey: ['books', 'list', { sort: 'popular', page: 0, size: 60 }],
    queryFn: () => booksApi.list({ sort: 'popular', page: 0, size: 60 }),
    staleTime: 10 * 60_000,
  })
  const candidates = pool.data?.content ?? []
  const pick = candidates.length ? candidates[(dayNumber() * 7919) % candidates.length] : null
  const detail = useQuery({ queryKey: ['book', pick?.id], queryFn: () => booksApi.get(pick!.id), enabled: !!pick, staleTime: 10 * 60_000 })
  if (!pick) return null
  const b = detail.data
  return (
    <Reveal as="section" className="mt-10" aria-label="Book of the day">
      <div className="relative overflow-hidden rounded-3xl border border-amber-200/60 bg-gradient-to-br from-amber-50 via-white to-rose-50 p-6 sm:p-8 dark:border-amber-500/20 dark:from-amber-500/10 dark:via-slate-900 dark:to-rose-500/10">
        <div className="pointer-events-none absolute -right-10 -top-10 size-48 rounded-full bg-amber-300/30 blur-3xl" aria-hidden />
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center">
          <Link to={`/books/${pick.id}`} className="animate-float mx-auto w-32 shrink-0 sm:mx-0 sm:w-36">
            <BookCover title={pick.title} authors={pick.authors} coverUrl={pick.coverUrl} className="shadow-2xl" />
          </Link>
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
              <Sparkles className="size-3.5" /> Book of the day
            </p>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">{pick.title}</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">by {pick.authors}</p>
            {b?.description ? (
              <p className="mt-3 line-clamp-3 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">{b.description}</p>
            ) : (
              <Skeleton className="mt-3 h-12 max-w-xl" />
            )}
            <div className="mt-5 flex flex-wrap gap-2">
              {b?.readable && (
                <Link to={`/books/${pick.id}/read`}>
                  <Button>
                    <BookOpenText className="size-4" /> Read now
                  </Button>
                </Link>
              )}
              <Link to={`/books/${pick.id}`}>
                <Button variant="outline">See details</Button>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </Reveal>
  )
}

export function DiscoverPage() {
  const { user } = useAuth()
  const { libraryName } = useSettings()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const genres = useQuery({ queryKey: ['books', 'genres'], queryFn: booksApi.genres, staleTime: 5 * 60_000 })
  const total = genres.data?.reduce((n, g) => n + g.count, 0) ?? 0
  const featured = FEATURED_GENRES.filter((g) => genres.data?.some((x) => x.genre === g))
  const reading = useQuery({ queryKey: ['my-reading'], queryFn: readingApi.mine, enabled: !!user })
  const inProgress = (reading.data ?? []).filter((r) => !r.finishedAt)
  const [surprising, setSurprising] = useState(false)

  const surprise = async () => {
    setSurprising(true)
    try {
      const first = await booksApi.list({ page: 0, size: 1 })
      const n = first.totalElements
      if (!n) return
      const page = await booksApi.list({ page: Math.floor(Math.random() * n), size: 1 })
      const book = page.content[0] ?? first.content[0]
      if (book) navigate(`/books/${book.id}`)
    } finally {
      setSurprising(false)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    navigate(q.trim() ? `/catalogue?q=${encodeURIComponent(q.trim())}` : '/catalogue')
  }

  return (
    <div>
      <section className="animate-hero-in relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-indigo-600 to-violet-600 bg-[length:200%_200%] px-6 py-10 text-white shadow-lg shadow-indigo-600/20 sm:px-10 sm:py-14">
        <div className="animate-drift pointer-events-none absolute -right-16 -top-16 size-72 rounded-full bg-white/10 blur-2xl" aria-hidden />
        <div className="animate-drift-slow pointer-events-none absolute -bottom-24 left-1/3 size-72 rounded-full bg-violet-400/20 blur-3xl" aria-hidden />
        <div className="relative max-w-2xl">
          <p className="text-sm font-medium text-indigo-100">
            {user ? `Welcome back, ${user.fullName.split(' ')[0]}` : `Welcome to ${libraryName}`}
          </p>
          <h1 className="animate-fade-up mt-2 text-3xl font-semibold tracking-tight [animation-delay:80ms] sm:text-4xl">Find your next great read</h1>
          <p className="mt-3 text-indigo-100">
            {total > 0
              ? `${total.toLocaleString()} books across ${genres.data!.length} genres. Classics from Project Gutenberg can be read free online.`
              : 'Search the catalogue, place holds and keep track of your loans.'}
          </p>
          <form onSubmit={submit} className="animate-fade-up mt-6 flex max-w-xl gap-2 rounded-2xl bg-white p-1.5 shadow-xl shadow-indigo-900/20 [animation-delay:160ms]">
            <label htmlFor="discover-search" className="sr-only">
              Search books
            </label>
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <input
                id="discover-search"
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Title, author or subject"
                className="h-11 w-full rounded-xl border-0 bg-transparent pl-9 pr-3 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-0"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-indigo-600 px-5 text-sm font-medium text-white transition hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
            >
              Search
            </button>
          </form>
          <button
            type="button"
            onClick={surprise}
            disabled={surprising}
            className="animate-fade-up group mt-4 inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm font-medium text-white ring-1 ring-white/25 backdrop-blur transition hover:bg-white/25 disabled:opacity-70 [animation-delay:240ms]"
          >
            <Shuffle className={cn('size-4 transition-transform duration-500 group-hover:rotate-180', surprising && 'animate-spin')} />
            Surprise me
          </button>
        </div>
      </section>

      {inProgress.length > 0 && <ContinueReading items={inProgress} />}
      <BookOfTheDay />

      {genres.data && genres.data.length > 0 && (
        <Reveal as="section" className="mt-10" aria-label="Browse by genre">
          <h2 className="mb-3 text-lg font-semibold tracking-tight text-slate-900 dark:text-white">Browse by genre</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
            {[...genres.data]
              .sort((a, b) => a.genre.localeCompare(b.genre))
              .map((g, i) => {
                const { icon: Icon, tint } = genreStyle(g.genre)
                return (
                  <Link
                    key={g.genre}
                    to={`/catalogue?genre=${encodeURIComponent(g.genre)}`}
                    style={{ animationDelay: `${Math.min(i, 24) * 25}ms` }}
                    className="animate-fade-up group flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                  >
                    <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg transition-transform duration-300 group-hover:rotate-6 group-hover:scale-110', tint)}>
                      <Icon className="size-[18px]" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-slate-900 dark:text-white">{g.genre}</span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400">
                        {g.count.toLocaleString()} {g.count === 1 ? 'book' : 'books'}
                      </span>
                    </span>
                  </Link>
                )
              })}
          </div>
        </Reveal>
      )}

      <Shelf title="Popular right now" query={{ sort: 'popular' }} href="/catalogue?sort=popular" />
      <Shelf title="Free to read now" query={{ paid: false, sort: 'popular' }} href="/catalogue?paid=false" />
      <Shelf title="Paid books" query={{ paid: true, sort: 'popular' }} href="/paid" />
      <Shelf title="Top rated" query={{ sort: 'rating' }} href="/catalogue?sort=rating" />
      <Shelf title="New arrivals" query={{ sort: 'recent' }} href="/catalogue" />
      {featured.map((g) => (
        <Shelf key={g} title={g} query={{ genre: g, sort: 'popular' }} href={`/catalogue?genre=${encodeURIComponent(g)}`} />
      ))}
    </div>
  )
}

export default DiscoverPage
