import { LanguageMenu } from '../components/LanguageMenu'
import { InstallButton } from '../components/OfflineBits'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, BookHeart, BookMarked, BookOpenText, LogIn, Search, ShoppingBag, Sparkles, Type } from 'lucide-react'
import { booksApi, type BookQuery } from '../api/endpoints'
import { BookCover } from '../components/BookCover'
import { BookTile } from '../components/BookTile'
import { Brand, ThemeToggle } from '../components/Layout'
import { Reveal } from '../components/Reveal'
import { Button, Skeleton } from '../components/ui'
import { useSettings } from '../hooks/settings'
import { cn } from '../lib/cn'
import { genreStyle } from '../lib/genres'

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

const features = [
  {
    icon: Type,
    title: 'Reads like a real book',
    text: 'Turn pages, pick from 11 fonts, change the size, margins and paper colour. Your place is saved.',
    tint: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
  },
  {
    icon: BookMarked,
    title: 'Borrow and reserve',
    text: 'See what is on the shelf right now, place a hold and get a message when it is ready to collect.',
    tint: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
  },
  {
    icon: ShoppingBag,
    title: 'Paid books in one place',
    text: 'Newer titles have their own section with prices, so you can borrow a copy or buy your own.',
    tint: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  },
  {
    icon: BookHeart,
    title: 'Your own shelf',
    text: 'Keep a want-to-read list, track what you finish and pick up where you left off on any device.',
    tint: 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
  },
]

const steps = [
  {
    title: 'Find a book',
    text: 'Search by title, author or subject, or browse by genre.',
  },
  {
    title: 'Read or borrow',
    text: 'Free classics open in the reader. For others, borrow a copy or buy one.',
  },
  {
    title: 'Keep going',
    text: 'Your shelf remembers your page, your lists and your loans.',
  },
]

function BookRow({
  title,
  subtitle,
  query,
  href,
  tone,
}: {
  title: string
  subtitle: string
  query: BookQuery
  href: string
  tone: 'emerald' | 'amber'
}) {
  const books = useBooks(query, 6)
  if (books.data && books.data.content.length === 0) return null
  return (
    <Reveal as="section" className="mt-16" aria-label={title}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">{title}</h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>
        <Link
          to={href}
          className={cn(
            'inline-flex items-center gap-1 text-sm font-semibold',
            tone === 'amber'
              ? 'text-amber-700 hover:text-amber-600 dark:text-amber-300'
              : 'text-emerald-700 hover:text-emerald-600 dark:text-emerald-300',
          )}
        >
          See all <ArrowRight className="size-4" />
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-6">
        {books.data
          ? books.data.content.map((b) => <BookTile key={b.id} book={b} />)
          : Array.from({ length: 6 }).map((_, i) => (
              <div key={i}>
                <Skeleton className="aspect-[2/3] w-full" />
                <Skeleton className="mt-2.5 h-4 w-4/5" />
              </div>
            ))}
      </div>
    </Reveal>
  )
}

/** The front page for visitors who aren't signed in: what the library offers and a quick way in. */
export function LandingPage() {
  const navigate = useNavigate()
  const { libraryName, allowRegistration } = useSettings()
  const [q, setQ] = useState('')
  const genres = useQuery({
    queryKey: ['books', 'genres'],
    queryFn: booksApi.genres,
    staleTime: 5 * 60_000,
  })
  const popular = useBooks({ sort: 'popular' }, 7)
  const free = useBooks({ paid: false }, 1)
  const paid = useBooks({ paid: true }, 1)
  const total = genres.data?.reduce((n, g) => n + g.count, 0)
  const topGenres = [...(genres.data ?? [])].sort((a, b) => b.count - a.count).slice(0, 12)
  const withCovers = popular.data?.content.filter((b) => b.coverUrl) ?? []
  const covers = (withCovers.length >= 3 ? withCovers : (popular.data?.content ?? [])).slice(0, 5)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    navigate(q.trim() ? `/catalogue?q=${encodeURIComponent(q.trim())}` : '/catalogue')
  }

  const joinLink = allowRegistration ? '/register' : '/login'
  const joinLabel = allowRegistration ? 'Join free' : 'Sign in'

  return (
    <div className="min-h-dvh bg-white text-slate-900 dark:bg-slate-950 dark:text-white">
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/80 backdrop-blur-md dark:border-slate-800/70 dark:bg-slate-950/80">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6 lg:px-8">
          <Brand />
          <nav className="ml-6 hidden items-center gap-1 md:flex" aria-label="Main">
            {[
              { to: '/discover', label: 'Discover' },
              { to: '/catalogue', label: 'Browse' },
              { to: '/catalogue?paid=false', label: 'Free to read' },
              { to: '/paid', label: 'Paid books' },
            ].map((l) => (
              <Link
                key={l.to}
                to={l.to}
                className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <InstallButton />
            <LanguageMenu />
            <ThemeToggle />
            <Link
              to="/login"
              className="hidden items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 sm:inline-flex dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <LogIn className="size-4" /> Sign in
            </Link>
            <Link to={joinLink}>
              <Button size="sm">{joinLabel}</Button>
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-indigo-50 via-white to-white dark:from-indigo-500/10 dark:via-slate-950 dark:to-slate-950"
            aria-hidden
          />
          <div
            className="animate-drift pointer-events-none absolute -right-24 top-10 size-96 rounded-full bg-violet-300/30 blur-3xl dark:bg-violet-500/15"
            aria-hidden
          />
          <div
            className="animate-drift-slow pointer-events-none absolute -left-24 top-48 size-80 rounded-full bg-indigo-300/30 blur-3xl dark:bg-indigo-500/15"
            aria-hidden
          />
          <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 pb-16 pt-14 sm:px-6 lg:grid-cols-[1.1fr_1fr] lg:px-8 lg:pb-24 lg:pt-20">
            <div className="animate-hero-in">
              <p className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-3 py-1 text-xs font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200">
                <Sparkles className="size-3.5" /> {libraryName}
              </p>
              <h1 className="mt-5 text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl lg:text-6xl">
                Your library,{' '}
                <span className="bg-gradient-to-r from-indigo-600 to-violet-600 bg-clip-text text-transparent dark:from-indigo-300 dark:to-violet-300">
                  open every hour
                </span>
              </h1>
              <p className="mt-5 max-w-xl text-lg leading-relaxed text-slate-600 dark:text-slate-300">
                Read {free.data ? `${count(free.data.totalElements)} classics` : 'thousands of classics'} free in your browser, borrow print
                copies, and find newer titles in the paid books section.
              </p>
              <form
                onSubmit={submit}
                className="mt-8 flex max-w-xl gap-2 rounded-2xl bg-white p-1.5 shadow-xl shadow-indigo-900/10 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800"
              >
                <label htmlFor="landing-search" className="sr-only">
                  Search books
                </label>
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="landing-search"
                    type="search"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Search a title, author or subject"
                    className="h-12 w-full rounded-xl border-0 bg-transparent pl-9 pr-3 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-0 dark:text-white"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white transition hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
                >
                  Search
                </button>
              </form>
              <div className="mt-5 flex flex-wrap gap-3">
                <Link to="/catalogue?paid=false">
                  <Button variant="outline">
                    <BookOpenText className="size-4" /> Start reading free
                  </Button>
                </Link>
                <Link to="/paid">
                  <Button variant="outline">
                    <ShoppingBag className="size-4" /> See paid books
                  </Button>
                </Link>
              </div>
            </div>

            {/* Cover collage */}
            <div className="relative mx-auto hidden h-[420px] w-full max-w-md sm:block" aria-hidden>
              {covers.length ? (
                covers.map((b, i) => {
                  const spots = [
                    'left-[30%] top-6 z-30 w-44 rotate-0',
                    'left-0 top-20 z-20 w-36 -rotate-6',
                    'right-0 top-16 z-20 w-36 rotate-6',
                    'left-[8%] bottom-0 z-10 w-32 -rotate-12 opacity-90',
                    'right-[6%] bottom-2 z-10 w-32 rotate-12 opacity-90',
                  ]
                  return (
                    <div
                      key={b.id}
                      className={cn('animate-float absolute drop-shadow-2xl', spots[i])}
                      style={{ animationDelay: `${i * 0.7}s` }}
                    >
                      <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} className="shadow-2xl" />
                    </div>
                  )
                })
              ) : (
                <Skeleton className="absolute left-[30%] top-6 aspect-[2/3] w-44" />
              )}
            </div>
          </div>
        </section>

        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          {/* Numbers */}
          <Reveal as="section" aria-label="The library in numbers" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'books in the catalogue', value: count(total) },
              {
                label: 'free to read online',
                value: count(free.data?.totalElements),
              },
              { label: 'paid titles', value: count(paid.data?.totalElements) },
              { label: 'genres', value: count(genres.data?.length) },
            ].map((s) => (
              <div key={s.label} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <p className="text-3xl font-semibold tracking-tight">{s.value}</p>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{s.label}</p>
              </div>
            ))}
          </Reveal>

          {/* Features */}
          <Reveal as="section" className="mt-20" aria-label="What you can do">
            <h2 className="text-center text-3xl font-semibold tracking-tight">Everything a reader needs</h2>
            <p className="mx-auto mt-2 max-w-xl text-center text-slate-500 dark:text-slate-400">
              One place to read, borrow and keep track of books.
            </p>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {features.map((f, i) => (
                <div
                  key={f.title}
                  style={{ animationDelay: `${i * 80}ms` }}
                  className="animate-fade-up rounded-2xl border border-slate-200 bg-white p-6 transition hover:-translate-y-1 hover:shadow-lg dark:border-slate-800 dark:bg-slate-900"
                >
                  <span className={cn('flex size-11 items-center justify-center rounded-xl', f.tint)}>
                    <f.icon className="size-5" />
                  </span>
                  <h3 className="mt-4 font-semibold">{f.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{f.text}</p>
                </div>
              ))}
            </div>
          </Reveal>

          <BookRow
            title="Free to read today"
            subtitle="Classics you can open in the reader right now."
            query={{ paid: false, sort: 'popular' }}
            href="/catalogue?paid=false"
            tone="emerald"
          />
          <BookRow
            title="Paid books"
            subtitle="Newer titles to borrow from the library or buy your own."
            query={{ paid: true, sort: 'popular' }}
            href="/paid"
            tone="amber"
          />

          {/* Genres */}
          {topGenres.length > 0 && (
            <Reveal as="section" className="mt-16" aria-label="Popular genres">
              <h2 className="text-2xl font-semibold tracking-tight">Pick a genre</h2>
              <div className="mt-5 flex flex-wrap gap-2">
                {topGenres.map((g) => {
                  const { icon: Icon, tint } = genreStyle(g.genre)
                  return (
                    <Link
                      key={g.genre}
                      to={`/catalogue?genre=${encodeURIComponent(g.genre)}`}
                      className="group inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white py-1.5 pl-1.5 pr-4 text-sm font-medium transition hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                    >
                      <span className={cn('flex size-7 items-center justify-center rounded-full', tint)}>
                        <Icon className="size-3.5" />
                      </span>
                      {g.genre}
                      <span className="text-xs text-slate-400">{g.count.toLocaleString()}</span>
                    </Link>
                  )
                })}
                <Link
                  to="/catalogue"
                  className="inline-flex items-center gap-1 rounded-full px-4 py-1.5 text-sm font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-300"
                >
                  All genres <ArrowRight className="size-4" />
                </Link>
              </div>
            </Reveal>
          )}

          {/* How it works */}
          <Reveal as="section" className="mt-20" aria-label="How it works">
            <h2 className="text-center text-3xl font-semibold tracking-tight">How it works</h2>
            <ol className="mt-10 grid gap-6 sm:grid-cols-3">
              {steps.map((s, i) => (
                <li key={s.title} className="relative rounded-2xl bg-slate-50 p-6 dark:bg-slate-900/60">
                  <span className="flex size-9 items-center justify-center rounded-full bg-indigo-600 text-sm font-semibold text-white">
                    {i + 1}
                  </span>
                  <h3 className="mt-4 font-semibold">{s.title}</h3>
                  <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">{s.text}</p>
                </li>
              ))}
            </ol>
          </Reveal>

          {/* Call to action */}
          <Reveal
            as="section"
            className="relative mt-20 overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 px-6 py-12 text-center text-white sm:px-12"
            aria-label="Get started"
          >
            <div
              className="animate-drift pointer-events-none absolute -right-16 -top-16 size-72 rounded-full bg-white/10 blur-2xl"
              aria-hidden
            />
            <h2 className="relative text-3xl font-semibold tracking-tight">Start your shelf today</h2>
            <p className="relative mx-auto mt-3 max-w-lg text-indigo-100">
              {allowRegistration
                ? 'A free account lets you borrow, reserve, save your reading place and keep your lists.'
                : 'Sign in with your library card to borrow, reserve and keep your lists.'}
            </p>
            <div className="relative mt-7 flex flex-wrap justify-center gap-3">
              <Link to={joinLink}>
                <button
                  type="button"
                  className="rounded-xl bg-white px-6 py-3 text-sm font-semibold text-indigo-700 shadow-lg transition hover:-translate-y-0.5 hover:shadow-xl"
                >
                  {allowRegistration ? 'Create a free account' : 'Sign in'}
                </button>
              </Link>
              <Link to="/discover">
                <button
                  type="button"
                  className="rounded-xl bg-white/15 px-6 py-3 text-sm font-semibold text-white ring-1 ring-white/30 transition hover:bg-white/25"
                >
                  Look around first
                </button>
              </Link>
            </div>
          </Reveal>
        </div>
      </main>

      <footer className="mt-20 border-t border-slate-200 dark:border-slate-800">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-start sm:justify-between sm:px-6 lg:px-8">
          <div>
            <Brand />
            <p className="mt-3 max-w-xs text-sm text-slate-500 dark:text-slate-400">
              Free books come from Project Gutenberg and are in the public domain.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-x-12 gap-y-2 text-sm">
            <Link to="/discover" className="text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">
              Discover
            </Link>
            <Link to="/catalogue" className="text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">
              Browse
            </Link>
            <Link to="/paid" className="text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">
              Paid books
            </Link>
            <Link to="/login" className="text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">
              Sign in
            </Link>
          </div>
        </div>
        <p className="pb-8 text-center text-xs text-slate-400">
          © {new Date().getFullYear()} {libraryName} · Shelfwise
        </p>
      </footer>
    </div>
  )
}

export default LandingPage
