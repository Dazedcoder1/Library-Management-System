import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { booksApi, type BookQuery } from '../api/endpoints'
import type { BookSummary } from '../api/types'
import { useAuth } from '../hooks/auth'
import { useSettings } from '../hooks/settings'
import { cn } from '../lib/cn'
import { genreStyle } from '../lib/genres'
import { BookCover } from '../components/BookCover'
import { Skeleton } from '../components/ui'

/** Genres that get their own shelf on the page, when the catalogue has them. */
const FEATURED_GENRES = ['Science Fiction', 'Mystery', 'Fantasy', 'Romance', 'Classics', 'Adventure', 'Poetry', 'History']

function ShelfBook({ book }: { book: BookSummary }) {
  return (
    <Link
      to={`/books/${book.id}`}
      className="group w-32 shrink-0 snap-start rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:w-36"
    >
      <div className="transition duration-200 group-hover:-translate-y-1 group-hover:drop-shadow-lg">
        <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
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
    <section className="mt-10" aria-label={title}>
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
        className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 [&::-webkit-scrollbar]:hidden"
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
    </section>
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

  const submit = (e: FormEvent) => {
    e.preventDefault()
    navigate(q.trim() ? `/catalogue?q=${encodeURIComponent(q.trim())}` : '/catalogue')
  }

  return (
    <div>
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-indigo-600 to-violet-600 px-6 py-10 text-white shadow-lg shadow-indigo-600/20 sm:px-10 sm:py-14">
        <div className="pointer-events-none absolute -right-16 -top-16 size-72 rounded-full bg-white/10 blur-2xl" aria-hidden />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 size-72 rounded-full bg-violet-400/20 blur-3xl" aria-hidden />
        <div className="relative max-w-2xl">
          <p className="text-sm font-medium text-indigo-100">
            {user ? `Welcome back, ${user.fullName.split(' ')[0]}` : `Welcome to ${libraryName}`}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Find your next great read</h1>
          <p className="mt-3 text-indigo-100">
            {total > 0
              ? `${total.toLocaleString()} books across ${genres.data!.length} genres. Classics from Project Gutenberg can be read free online.`
              : 'Search the catalogue, place holds and keep track of your loans.'}
          </p>
          <form onSubmit={submit} className="mt-6 flex max-w-xl gap-2 rounded-2xl bg-white p-1.5 shadow-xl shadow-indigo-900/20">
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
        </div>
      </section>

      {genres.data && genres.data.length > 0 && (
        <section className="mt-10" aria-label="Browse by genre">
          <h2 className="mb-3 text-lg font-semibold tracking-tight text-slate-900 dark:text-white">Browse by genre</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
            {[...genres.data]
              .sort((a, b) => a.genre.localeCompare(b.genre))
              .map((g) => {
                const { icon: Icon, tint } = genreStyle(g.genre)
                return (
                  <Link
                    key={g.genre}
                    to={`/catalogue?genre=${encodeURIComponent(g.genre)}`}
                    className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                  >
                    <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', tint)}>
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
        </section>
      )}

      <Shelf title="Popular right now" query={{ sort: 'popular' }} href="/catalogue?sort=popular" />
      <Shelf title="Top rated" query={{ sort: 'rating' }} href="/catalogue?sort=rating" />
      <Shelf title="New arrivals" query={{ sort: 'recent' }} href="/catalogue" />
      {featured.map((g) => (
        <Shelf key={g} title={g} query={{ genre: g, sort: 'popular' }} href={`/catalogue?genre=${encodeURIComponent(g)}`} />
      ))}
    </div>
  )
}

export default DiscoverPage
