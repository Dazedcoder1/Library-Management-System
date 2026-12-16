import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { booksApi, type BookQuery } from '../api/endpoints'
import type { BookSummary as Book } from '../api/types'
import { BookCover } from '../components/BookCover'
import { ThemeToggle } from '../components/Layout'
import { LanguageMenu } from '../components/LanguageMenu'
import { InstallButton } from '../components/OfflineBits'
import { Reveal } from '../components/Reveal'
import { Skeleton } from '../components/ui'
import { usePrice, useSettings } from '../hooks/settings'
import { cn } from '../lib/cn'

// An editorial front page in the manner of a literary foundation's site: a black bar of
// tabs, a red masthead with a quote, black-and-white pictures, capital headings, thin rules
// and a dark shelf of books. Square corners throughout.

function useBooks(query: BookQuery, size: number) {
  return useQuery({
    queryKey: ['books', 'list', { ...query, page: 0, size }],
    queryFn: () => booksApi.list({ ...query, page: 0, size }),
    staleTime: 5 * 60_000,
  })
}

function count(n: number | undefined) {
  return n === undefined ? '–' : n.toLocaleString()
}

const RED = 'bg-indigo-600'
const RED_TEXT = 'text-indigo-600 dark:text-[var(--color-indigo-400)]'

/** A small capitals link with a red arrow in front, like "▸ SEE ALL BOOKS". */
function ArrowLink({ to, children, light = false }: { to: string; children: ReactNode; light?: boolean }) {
  return (
    <Link
      to={to}
      className={cn(
        'group inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-wider',
        light ? 'text-white hover:text-white/80' : 'text-slate-900 hover:text-indigo-600 dark:text-white dark:hover:text-[var(--color-indigo-400)]',
      )}
    >
      <span className={cn('text-xs transition group-hover:translate-x-0.5', light ? 'text-[var(--color-indigo-400)]' : RED_TEXT)} aria-hidden>
        ▶
      </span>
      {children}
    </Link>
  )
}

function SectionTitle({ children, light = false }: { children: ReactNode; light?: boolean }) {
  return (
    <h2 className={cn('text-2xl font-semibold uppercase tracking-wide sm:text-[1.7rem]', light ? 'text-white' : 'text-slate-900 dark:text-white')}>
      {children}
    </h2>
  )
}

/** Covers set out in black and white, used as the picture behind a tile. */
function CoverWall({ books, cols = 3, className }: { books: Book[]; cols?: number; className?: string }) {
  return (
    <div
      className={cn('absolute inset-0 grid gap-1 opacity-90 grayscale contrast-125', className)}
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      aria-hidden
    >
      {books.map((b) => (
        <BookCover key={b.id} title={b.title} authors={b.authors} coverUrl={b.coverUrl} className="h-full rounded-none shadow-none ring-0" />
      ))}
    </div>
  )
}

/** One cover with its title under it, for the dark shelf. */
function ShelfBook({ book }: { book: Book }) {
  const price = usePrice()
  return (
    <Link to={`/books/${book.id}`} className="tile-in group block text-center focus-visible:outline-none">
      <div className="book-3d mx-auto w-full max-w-[9.5rem] group-focus-visible:ring-2 group-focus-visible:ring-[var(--color-indigo-400)]">
        <div className="book-3d-inner">
          <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} className="rounded-none shadow-lg shadow-black/40 ring-0" />
        </div>
      </div>
      <p className="mx-auto mt-3 line-clamp-2 max-w-[9.5rem] text-sm font-semibold leading-snug text-white" translate="no">
        {book.title}
      </p>
      {book.price != null && <p className="mt-1 text-sm text-[var(--color-indigo-300)]">{price(book.price)}</p>}
    </Link>
  )
}

function Shelf({ title, query, href, more }: { title: string; query: BookQuery; href: string; more: string }) {
  const books = useBooks(query, 6)
  if (books.data && books.data.content.length === 0) return null
  return (
    <Reveal as="section" className="border-t border-white/15 py-12 first:border-t-0" aria-label={title}>
      <SectionTitle light>{title}</SectionTitle>
      <div className="mt-8 grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:grid-cols-6">
        {books.data
          ? books.data.content.map((b) => <ShelfBook key={b.id} book={b} />)
          : Array.from({ length: 6 }).map((_, i) => (
              <div key={i}>
                <Skeleton className="mx-auto aspect-[2/3] w-full max-w-[9.5rem] rounded-none bg-white/10" />
                <Skeleton className="mx-auto mt-3 h-4 w-3/4 rounded-none bg-white/10" />
              </div>
            ))}
      </div>
      <div className="mt-8 text-right">
        <ArrowLink to={href} light>
          {more}
        </ArrowLink>
      </div>
    </Reveal>
  )
}

const offers = [
  {
    title: 'Reads like a real book',
    text: 'Turn pages, pick from 11 fonts, change the size, margins and paper colour. Your place is saved.',
  },
  {
    title: 'Borrow and reserve',
    text: 'See what is on the shelf right now, place a hold and get a message when it is ready to collect.',
  },
  {
    title: 'Paid books in one place',
    text: 'Newer titles have their own section with prices, so you can borrow a copy or buy your own.',
  },
  {
    title: 'Listen, highlight and keep notes',
    text: 'Have a chapter read aloud, mark the lines you love and share them as quote pictures.',
  },
]

/** The front page for visitors who aren't signed in. */
export function LandingPage() {
  const navigate = useNavigate()
  const { libraryName, allowRegistration } = useSettings()
  const [q, setQ] = useState('')
  const genres = useQuery({
    queryKey: ['books', 'genres'],
    queryFn: booksApi.genres,
    staleTime: 5 * 60_000,
  })
  const popular = useBooks({ sort: 'popular' }, 24)
  const free = useBooks({ paid: false }, 1)
  const paid = useBooks({ paid: true }, 1)
  const total = genres.data?.reduce((n, g) => n + g.count, 0)
  const topGenres = [...(genres.data ?? [])].sort((a, b) => b.count - a.count).slice(0, 15)
  const withCovers = popular.data?.content.filter((b) => b.coverUrl) ?? []
  const pool = withCovers.length >= 12 ? withCovers : (popular.data?.content ?? [])
  const wall = pool.slice(0, 12)
  const tiles = [pool.slice(12, 16), pool.slice(16, 20), pool.slice(20, 24)]

  const submit = (e: FormEvent) => {
    e.preventDefault()
    navigate(q.trim() ? `/catalogue?q=${encodeURIComponent(q.trim())}` : '/catalogue')
  }

  const joinLink = allowRegistration ? '/register' : '/login'
  const joinLabel = allowRegistration ? 'Join free' : 'Sign in'
  const darkControl =
    'flex items-center gap-1 p-2 text-white/80 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white'

  const steps = [
    { title: 'Find a book', text: 'Search by title, author or subject, or browse by genre.', to: '/catalogue', books: tiles[0] },
    {
      title: 'Read or borrow',
      text: 'Free classics open in the reader. For others, borrow a copy or buy one.',
      to: '/catalogue?paid=false',
      books: tiles[1],
    },
    { title: 'Keep going', text: 'Your shelf remembers your page, your lists and your loans.', to: joinLink, books: tiles[2] },
  ]

  return (
    <div className="font-editorial min-h-dvh bg-white text-slate-900 dark:bg-slate-950 dark:text-white">
      {/* Black bar of tabs */}
      <div className="bg-black text-white">
        <div className="mx-auto flex h-14 max-w-6xl items-stretch px-4 sm:px-6">
          <nav className="flex items-stretch" aria-label="Sections">
            <Link to="/" className={cn(RED, 'flex items-center px-4 text-xs font-semibold uppercase leading-tight tracking-wide sm:px-6')}>
              Shelfwise
            </Link>
            <Link
              to="/catalogue?paid=false"
              className="hidden items-center px-4 text-xs font-semibold uppercase leading-tight tracking-wide text-white/85 hover:bg-white/10 hover:text-white sm:flex sm:px-6"
            >
              Free to read
            </Link>
            <Link
              to="/paid"
              className="hidden items-center px-4 text-xs font-semibold uppercase leading-tight tracking-wide text-white/85 hover:bg-white/10 hover:text-white sm:flex sm:px-6"
            >
              Paid books
            </Link>
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <InstallButton className={cn(darkControl, 'h-9 shrink-0 whitespace-nowrap text-sm')} />
            <LanguageMenu buttonClassName={darkControl} />
            <ThemeToggle className={darkControl} />
            <Link to="/login" className="ml-1 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-white/85 hover:bg-white/10 hover:text-white">
              Sign in
            </Link>
          </div>
        </div>
      </div>

      {/* Red masthead */}
      <header className={cn(RED, 'text-white')}>
        <div className="mx-auto max-w-6xl px-4 pt-10 sm:px-6 sm:pt-12">
          <div className="flex items-start justify-between gap-6">
            <div className="animate-hero-in min-w-0">
              <h1 className="animate-rise text-4xl font-medium uppercase leading-none tracking-wide sm:text-5xl" translate="no">
                {libraryName}
              </h1>
              <p className="animate-rise mt-4 max-w-2xl text-lg font-light italic text-white/95 [animation-delay:180ms] sm:text-2xl">
                ‘A library that never closes: thousands of books, free to read and open to everyone.’
              </p>
            </div>
            <Link
              to={joinLink}
              className="hidden shrink-0 border-2 border-white px-4 py-3 text-center text-sm font-semibold uppercase leading-snug tracking-wide transition hover:bg-white hover:text-indigo-600 sm:block"
            >
              {joinLabel}
            </Link>
          </div>
          <nav className="mt-8 flex flex-wrap gap-x-8 gap-y-1 pb-4 sm:mt-14" aria-label="Main">
            {[
              { to: '/discover', label: 'Discover' },
              { to: '/catalogue', label: 'Browse' },
              { to: '/catalogue?paid=false', label: 'Free to read' },
              { to: '/paid', label: 'Paid books' },
              { to: '/ask', label: 'Ask a librarian' },
            ].map((l, i) => (
              <Link
                key={l.to}
                to={l.to}
                style={{ animationDelay: `${300 + i * 70}ms` }}
                className="animate-fade-up relative py-2 text-base font-medium uppercase tracking-wide after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:origin-left after:scale-x-0 after:bg-white after:transition-transform after:duration-300 hover:after:scale-x-100 sm:text-lg"
              >
                {l.label}
              </Link>
            ))}
            <Link to={joinLink} className="border-b-2 border-transparent py-2 text-base font-medium uppercase tracking-wide hover:border-white sm:hidden">
              {joinLabel}
            </Link>
          </nav>
        </div>
      </header>

      <main>
        {/* Grey band: black-and-white feature and a dark text panel */}
        <section className="bg-slate-200 py-10 sm:py-14 dark:bg-slate-900" aria-label="Start reading">
          <div className="mx-auto grid grid-cols-1 max-w-6xl gap-4 px-4 sm:px-6 lg:grid-cols-[1.75fr_minmax(0,1fr)]">
            <Link to="/catalogue?paid=false" className="group relative block min-h-[22rem] overflow-hidden bg-slate-800 sm:min-h-[26rem]">
              {wall.length > 0 && <CoverWall books={wall} cols={6} className="animate-ken-burns" />}
              <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/60 to-black/20" aria-hidden />
              <div className="relative flex h-full min-h-[22rem] flex-col justify-between p-6 sm:min-h-[26rem] sm:p-10">
                <div>
                  <p className="text-3xl font-bold uppercase leading-[1.05] text-white sm:text-5xl">Read the classics</p>
                  <p className="mt-2 text-5xl font-bold leading-none text-[#ff3b42] sm:text-7xl">
                    {free.data ? (
                      <>
                        {count(free.data.totalElements)} <span className="text-3xl sm:text-5xl">free</span>
                      </>
                    ) : (
                      <Skeleton className="h-12 w-56 rounded-none bg-white/15 sm:h-16 sm:w-80" />
                    )}
                  </p>
                </div>
                <span className="inline-flex w-fit items-center gap-3 bg-black px-5 py-3 text-sm font-semibold uppercase tracking-wider text-white sm:text-lg">
                  Start reading free
                  <span className="text-[#ff3b42] transition group-hover:translate-x-1" aria-hidden>
                    ▶
                  </span>
                </span>
              </div>
            </Link>

            <div className="flex flex-col justify-between bg-slate-800 p-6 text-white sm:p-8">
              <div>
                <p className="text-lg font-light leading-relaxed text-white/90">
                  Read {free.data ? `${count(free.data.totalElements)} classics` : 'thousands of classics'} free in your browser, borrow print
                  copies, and find newer titles in the paid books section.
                </p>
                <form onSubmit={submit} className="mt-6 flex border-2 border-white/70 focus-within:border-white" role="search">
                  <label htmlFor="landing-search" className="sr-only">
                    Search books
                  </label>
                  <input
                    id="landing-search"
                    type="search"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Search a title, author or subject"
                    className="h-12 min-w-0 flex-1 border-0 bg-transparent px-3 text-white placeholder:text-white/55 focus:outline-none focus:ring-0"
                  />
                  <button type="submit" aria-label="Search" title="Search" className={cn(RED, 'px-4 text-white hover:brightness-110')}>
                    <Search className="size-5" />
                  </button>
                </form>
              </div>
              <dl className="mt-8 grid grid-cols-2 gap-x-4 gap-y-5 border-t border-white/20 pt-6">
                {[
                  { label: 'books in the catalogue', value: count(total) },
                  { label: 'free to read online', value: count(free.data?.totalElements) },
                  { label: 'paid titles', value: count(paid.data?.totalElements) },
                  { label: 'genres', value: count(genres.data?.length) },
                ].map((s) => (
                  <div key={s.label} className="flex flex-col-reverse">
                    <dt className="text-xs uppercase tracking-wider text-white/65">{s.label}</dt>
                    <dd className="text-2xl font-semibold">{s.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          {/* What we offer */}
          <Reveal as="section" className="grid grid-cols-1 gap-10 py-14 lg:grid-cols-[2fr_minmax(0,1fr)]" aria-label="What you can do">
            <div>
              <SectionTitle>What we offer</SectionTitle>
              <p className="mt-4 max-w-2xl text-lg font-light leading-relaxed text-slate-700 dark:text-slate-300">
                One place to read, borrow and keep track of books.
              </p>
              <dl className="mt-8 grid grid-cols-1 gap-x-10 gap-y-7 sm:grid-cols-2">
                {offers.map((o) => (
                  <div key={o.title} className="border-l-4 border-indigo-600 pl-4">
                    <dt className="font-semibold uppercase tracking-wide">{o.title}</dt>
                    <dd className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-400">{o.text}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <aside className="self-start border-t-4 border-black pt-6 dark:border-white">
              <h3 className="text-lg font-semibold uppercase tracking-wide">Start your shelf today</h3>
              <p className="mt-3 leading-relaxed text-slate-600 dark:text-slate-400">
                {allowRegistration
                  ? 'A free account lets you borrow, reserve, save your reading place and keep your lists.'
                  : 'Sign in with your library card to borrow, reserve and keep your lists.'}
              </p>
              <div className="mt-5 flex flex-col items-start gap-3">
                <ArrowLink to={joinLink}>{allowRegistration ? 'Create a free account' : 'Sign in'}</ArrowLink>
                <ArrowLink to="/discover">Look around first</ArrowLink>
              </div>
            </aside>
          </Reveal>

          {/* Three picture tiles */}
          <Reveal as="section" className="border-t border-slate-900 py-14 dark:border-white/30" aria-label="How it works">
            <SectionTitle>How it works</SectionTitle>
            <ol className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-3">
              {steps.map((s) => (
                <li key={s.title}>
                  <Link to={s.to} className="group block">
                    <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-slate-800">
                      {s.books.length > 0 && <CoverWall books={s.books} cols={4} className="transition duration-700 group-hover:scale-105" />}
                      <div className="absolute inset-0 bg-black/65 transition group-hover:bg-black/55" aria-hidden />
                      <p className="relative px-4 text-center text-3xl font-bold uppercase leading-tight text-white [text-shadow:0_2px_12px_rgb(0_0_0/0.7)]">{s.title}</p>
                    </div>
                  </Link>
                  <p className="mt-3 leading-relaxed text-slate-600 dark:text-slate-400">{s.text}</p>
                </li>
              ))}
            </ol>
          </Reveal>
        </div>

        {/* The dark shelf */}
        <section className="bg-slate-800 text-white" aria-label="Books">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <Shelf title="Popular books" query={{ sort: 'popular' }} href="/catalogue" more="See all books" />
            <Shelf title="Free to read today" query={{ paid: false, sort: 'popular' }} href="/catalogue?paid=false" more="See all free books" />
            <Shelf title="Paid books" query={{ paid: true, sort: 'popular' }} href="/paid" more="See all paid books" />

            {topGenres.length > 0 && (
              <Reveal as="section" className="border-t border-white/15 py-12" aria-label="Popular genres">
                <SectionTitle light>Browse by genre</SectionTitle>
                <ul className="mt-6 grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                  {topGenres.map((g) => (
                    <li key={g.genre}>
                      <Link to={`/catalogue?genre=${encodeURIComponent(g.genre)}`} className="group flex items-baseline gap-2 text-white/90 hover:text-white">
                        <span className="text-xs text-[var(--color-indigo-400)]" aria-hidden>
                          ▶
                        </span>
                        <span className="font-medium uppercase tracking-wide group-hover:underline">{g.genre}</span>
                        <span className="text-sm text-white/50">{g.count.toLocaleString()}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Reveal>
            )}
          </div>
        </section>
      </main>

      <footer className="bg-slate-900 text-white">
        <div className="mx-auto grid grid-cols-1 max-w-6xl gap-8 px-4 py-12 sm:grid-cols-[1.4fr_minmax(0,1fr)_1fr] sm:px-6">
          <div>
            <p className="text-lg font-medium uppercase tracking-wide" translate="no">
              {libraryName}
            </p>
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-white/65">Free books come from Project Gutenberg and are in the public domain.</p>
          </div>
          <nav className="flex flex-col items-start gap-2 text-sm" aria-label="Footer">
            <Link to="/discover" className="text-white/75 hover:text-white">
              Discover
            </Link>
            <Link to="/catalogue" className="text-white/75 hover:text-white">
              Browse
            </Link>
            <Link to="/paid" className="text-white/75 hover:text-white">
              Paid books
            </Link>
          </nav>
          <nav className="flex flex-col items-start gap-2 text-sm" aria-label="Account">
            <Link to="/login" className="text-white/75 hover:text-white">
              Sign in
            </Link>
            {allowRegistration && (
              <Link to="/register" className="text-white/75 hover:text-white">
                Join free
              </Link>
            )}
          </nav>
        </div>
        <p className="border-t border-white/10 px-4 py-5 text-center text-xs text-white/50">
          © {new Date().getFullYear()} {libraryName} · Shelfwise
        </p>
      </footer>
    </div>
  )
}

export default LandingPage
