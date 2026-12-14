import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ChevronLeft, ChevronRight, ExternalLink, List, Minus, Plus, Type, X } from 'lucide-react'
import { readingApi } from '../api/endpoints'
import { errorMessage } from '../api/client'
import { useAuth } from '../hooks/auth'
import { cn } from '../lib/cn'
import { pageAt, paginate } from '../lib/paginate'
import { Button, Spinner } from '../components/ui'

type ReaderTheme = 'light' | 'sepia' | 'dark'
interface Prefs {
  size: number
  theme: ReaderTheme
  font: 'serif' | 'sans'
}

const PREFS_KEY = 'shelfwise.reader'
const SIZES = [15, 17, 19, 21, 24]

function loadPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<Prefs>
    return { size: SIZES.includes(p.size ?? 0) ? p.size! : 19, theme: p.theme ?? 'light', font: p.font ?? 'serif' }
  } catch {
    return { size: 19, theme: 'light', font: 'serif' }
  }
}

const themes: Record<ReaderTheme, { page: string; text: string; chrome: string; muted: string; label: string; swatch: string }> = {
  light: { page: 'bg-white', text: 'text-slate-800', chrome: 'bg-white/90 border-slate-200', muted: 'text-slate-500', label: 'Light', swatch: 'bg-white' },
  sepia: { page: 'bg-[#f6efe1]', text: 'text-[#4a3b28]', chrome: 'bg-[#f6efe1]/90 border-[#e4d8bf]', muted: 'text-[#8a7556]', label: 'Sepia', swatch: 'bg-[#f6efe1]' },
  dark: { page: 'bg-slate-950', text: 'text-slate-200', chrome: 'bg-slate-950/90 border-slate-800', muted: 'text-slate-400', label: 'Dark', swatch: 'bg-slate-900' },
}

/** Roughly how many characters fit on one page at a font size. */
function perPage(size: number) {
  const height = typeof window === 'undefined' ? 800 : window.innerHeight
  const width = typeof window === 'undefined' ? 1024 : Math.min(window.innerWidth, 720)
  const lines = Math.max(10, Math.floor((height - 190) / (size * 1.75)))
  const perLine = Math.max(28, Math.floor((width - 48) / (size * 0.5)))
  return Math.round(lines * perLine * 0.9)
}

export default function ReaderPage() {
  const { id } = useParams()
  const bookId = Number(id)
  const { user } = useAuth()
  const qc = useQueryClient()
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs)
  const [page, setPage] = useState(0)
  const [direction, setDirection] = useState<'next' | 'prev'>('next')
  const [panel, setPanel] = useState<'chapters' | 'type' | null>(null)
  const [restored, setRestored] = useState(false)
  const [viewport, setViewport] = useState(() => (typeof window === 'undefined' ? 0 : window.innerWidth * 10000 + window.innerHeight))

  const text = useQuery({ queryKey: ['book-text', bookId], queryFn: () => readingApi.text(bookId), staleTime: Infinity, retry: false })
  const mine = useQuery({ queryKey: ['my-reading'], queryFn: readingApi.mine, enabled: !!user })

  useEffect(() => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)), [prefs])

  useEffect(() => {
    const onResize = () => setViewport(window.innerWidth * 10000 + window.innerHeight)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const pages = useMemo(() => (text.data ? paginate(text.data.text, perPage(prefs.size)) : []), [text.data, prefs.size, viewport])
  const offset = useRef(0)

  // Opens the book where the reader left off, once both the text and their place have loaded.
  useEffect(() => {
    if (restored || !pages.length || (user && mine.isLoading)) return
    const saved = mine.data?.find((r) => r.bookId === bookId)
    const at = saved && !saved.finishedAt ? saved.position : 0
    offset.current = at
    setPage(pageAt(pages, at))
    setRestored(true)
  }, [restored, pages, user, mine.isLoading, mine.data, bookId])

  // Keeps the same place when the font size or window changes the page breaks.
  useEffect(() => {
    if (restored && pages.length) setPage(pageAt(pages, offset.current))
    }, [pages])

  // Saves the reader's place a moment after they stop turning pages.
  useEffect(() => {
    if (!user || !restored || !pages.length) return
    const p = pages[Math.min(page, pages.length - 1)]
    const percent = pages.length === 1 ? 100 : Math.round(((page + 1) / pages.length) * 10000) / 100
    const t = setTimeout(() => {
      readingApi
        .save(bookId, { position: p.start, percent })
        .then(() => {
          qc.invalidateQueries({ queryKey: ['my-reading'], refetchType: 'none' })
          qc.invalidateQueries({ queryKey: ['book', bookId] })
          qc.invalidateQueries({ queryKey: ['my-stats'] })
        })
        .catch(() => undefined)
    }, 1200)
    return () => clearTimeout(t)
  }, [page, pages, user, restored, bookId, qc])

  const go = useCallback(
    (to: number) => {
      if (!pages.length) return
      const next = Math.max(0, Math.min(pages.length - 1, to))
      if (next === page) return
      setDirection(next > page ? 'next' : 'prev')
      setPage(next)
      offset.current = pages[next].start
      window.scrollTo({ top: 0 })
    },
    [page, pages],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) {
        e.preventDefault()
        go(page + 1)
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) {
        e.preventDefault()
        go(page - 1)
      } else if (e.key === 'Escape') setPanel(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, page])

  // Swipe left or right on a phone to turn the page.
  const touch = useRef<{ x: number; y: number } | null>(null)
  const onTouchStart = (e: React.TouchEvent) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })
  const onTouchEnd = (e: React.TouchEvent) => {
    if (!touch.current) return
    const dx = e.changedTouches[0].clientX - touch.current.x
    const dy = e.changedTouches[0].clientY - touch.current.y
    touch.current = null
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? page + 1 : page - 1)
  }

  const t = themes[prefs.theme]
  const current = pages[page]
  const chapters = text.data?.chapters ?? []
  const chapterIndex = current ? chapters.reduce((found, c, i) => (c.offset <= current.start + 5 ? i : found), -1) : -1
  const percent = pages.length ? Math.round(((page + 1) / pages.length) * 100) : 0

  if (text.isLoading) {
    return (
      <div className={cn('flex min-h-dvh flex-col items-center justify-center gap-3', t.page, t.muted)}>
        <Spinner className="size-7" />
        <p className="text-sm">Opening the book…</p>
      </div>
    )
  }

  if (text.isError || !text.data) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-slate-50 px-6 text-center dark:bg-slate-950">
        <p className="max-w-md text-slate-700 dark:text-slate-200">{errorMessage(text.error)}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Link to={`/books/${bookId}`}>
            <Button variant="outline">
              <ArrowLeft className="size-4" /> Back to the book
            </Button>
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className={cn('min-h-dvh transition-colors duration-300', t.page, t.text)} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <header className={cn('sticky top-0 z-20 border-b backdrop-blur-md', t.chrome)}>
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-2 px-3">
          <Link
            to={`/books/${bookId}`}
            className={cn('rounded-lg p-2 hover:bg-black/5 dark:hover:bg-white/10', t.muted)}
            aria-label="Close the reader"
          >
            <ArrowLeft className="size-5" />
          </Link>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{text.data.title}</p>
            <p className={cn('truncate text-xs', t.muted)}>
              {chapterIndex >= 0 ? chapters[chapterIndex].title : text.data.authors}
            </p>
          </div>
          {chapters.length > 0 && (
            <button
              type="button"
              onClick={() => setPanel(panel === 'chapters' ? null : 'chapters')}
              aria-expanded={panel === 'chapters'}
              className={cn('rounded-lg p-2 hover:bg-black/5 dark:hover:bg-white/10', t.muted)}
              aria-label="Chapters"
            >
              <List className="size-5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setPanel(panel === 'type' ? null : 'type')}
            aria-expanded={panel === 'type'}
            className={cn('rounded-lg p-2 hover:bg-black/5 dark:hover:bg-white/10', t.muted)}
            aria-label="Text settings"
          >
            <Type className="size-5" />
          </button>
        </div>
        <div className="h-0.5 bg-black/5 dark:bg-white/10">
          <div className="h-full bg-indigo-500 transition-[width] duration-500 ease-out" style={{ width: `${percent}%` }} />
        </div>
      </header>

      {panel && (
        <div className="fixed inset-0 z-30" onClick={() => setPanel(null)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'animate-slide-down absolute right-3 top-16 w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border shadow-2xl',
              t.chrome,
              t.page,
            )}
          >
            <div className="flex items-center justify-between border-b border-black/5 px-4 py-3 dark:border-white/10">
              <p className="text-sm font-semibold">{panel === 'chapters' ? 'Chapters' : 'Text'}</p>
              <button type="button" onClick={() => setPanel(null)} className={cn('rounded p-1', t.muted)} aria-label="Close">
                <X className="size-4" />
              </button>
            </div>
            {panel === 'chapters' ? (
              <ol className="max-h-[60vh] overflow-y-auto py-1">
                {chapters.map((c, i) => (
                  <li key={c.offset}>
                    <button
                      type="button"
                      onClick={() => {
                        go(pageAt(pages, c.offset))
                        setPanel(null)
                      }}
                      className={cn(
                        'w-full px-4 py-2 text-left text-sm hover:bg-black/5 dark:hover:bg-white/10',
                        i === chapterIndex && 'font-semibold text-indigo-600 dark:text-indigo-300',
                      )}
                    >
                      {c.title}
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="space-y-4 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm">Size</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Smaller text"
                      disabled={prefs.size === SIZES[0]}
                      onClick={() => setPrefs({ ...prefs, size: SIZES[Math.max(0, SIZES.indexOf(prefs.size) - 1)] })}
                      className="rounded-lg border border-black/10 p-2 disabled:opacity-40 dark:border-white/15"
                    >
                      <Minus className="size-4" />
                    </button>
                    <span className="w-10 text-center text-sm tabular-nums">{prefs.size}</span>
                    <button
                      type="button"
                      aria-label="Larger text"
                      disabled={prefs.size === SIZES[SIZES.length - 1]}
                      onClick={() => setPrefs({ ...prefs, size: SIZES[Math.min(SIZES.length - 1, SIZES.indexOf(prefs.size) + 1)] })}
                      className="rounded-lg border border-black/10 p-2 disabled:opacity-40 dark:border-white/15"
                    >
                      <Plus className="size-4" />
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm">Font</span>
                  <div className="flex gap-1">
                    {(['serif', 'sans'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        aria-pressed={prefs.font === f}
                        onClick={() => setPrefs({ ...prefs, font: f })}
                        className={cn(
                          'rounded-lg border px-3 py-1.5 text-sm',
                          f === 'serif' ? 'font-serif' : 'font-sans',
                          prefs.font === f ? 'border-indigo-500 text-indigo-600 dark:text-indigo-300' : 'border-black/10 dark:border-white/15',
                        )}
                      >
                        {f === 'serif' ? 'Serif' : 'Sans'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm">Page</span>
                  <div className="flex gap-2">
                    {(Object.keys(themes) as ReaderTheme[]).map((k) => (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={prefs.theme === k}
                        aria-label={themes[k].label}
                        title={themes[k].label}
                        onClick={() => setPrefs({ ...prefs, theme: k })}
                        className={cn(
                          'size-8 rounded-full border-2 transition-transform hover:scale-110',
                          themes[k].swatch,
                          prefs.theme === k ? 'border-indigo-500' : 'border-black/10 dark:border-white/20',
                        )}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <main className="mx-auto max-w-[44rem] px-6 pb-32 pt-10 sm:px-8">
        <article
          key={page}
          className={cn(
            'leading-[1.75]',
            prefs.font === 'serif' ? 'font-serif' : 'font-sans',
            direction === 'next' ? 'animate-page-next' : 'animate-page-prev',
          )}
          style={{ fontSize: prefs.size }}
          aria-live="polite"
        >
          {current?.blocks.map((b, i) =>
            b.kind === 'heading' ? (
              <h2 key={i} className="mb-6 mt-2 text-center text-[1.3em] font-semibold tracking-wide">
                {b.text}
              </h2>
            ) : b.kind === 'verse' ? (
              <p key={i} className="mb-[1em] whitespace-pre-line">
                {b.text}
              </p>
            ) : (
              <p key={i} className="mb-[1em] text-pretty indent-[1.5em] first:indent-0">
                {b.text}
              </p>
            ),
          )}
          {page === pages.length - 1 && (
            <div className={cn('mt-12 border-t border-black/10 pt-6 text-center text-sm dark:border-white/10', t.muted)}>
              <p className="font-medium">The end</p>
              <p className="mt-1">
                {user ? 'This book is now on your finished shelf.' : 'Sign in next time to keep track of the books you finish.'}
              </p>
              <a
                href={text.data.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex items-center gap-1 text-indigo-600 hover:underline dark:text-indigo-300"
              >
                From Project Gutenberg <ExternalLink className="size-3.5" />
              </a>
            </div>
          )}
        </article>
      </main>

      <footer className={cn('fixed inset-x-0 bottom-0 z-20 border-t backdrop-blur-md', t.chrome)}>
        <div className="mx-auto flex h-16 max-w-3xl items-center gap-3 px-3">
          <button
            type="button"
            onClick={() => go(page - 1)}
            disabled={page === 0}
            className="rounded-full p-2.5 transition hover:bg-black/5 active:scale-90 disabled:opacity-30 dark:hover:bg-white/10"
            aria-label="Previous page"
          >
            <ChevronLeft className="size-5" />
          </button>
          <input
            type="range"
            min={0}
            max={Math.max(0, pages.length - 1)}
            value={page}
            onChange={(e) => go(Number(e.target.value))}
            aria-label="Page"
            className="h-1 flex-1 cursor-pointer accent-indigo-500"
          />
          <span className={cn('w-24 text-right text-xs tabular-nums', t.muted)}>
            {page + 1} of {pages.length}
          </span>
          <button
            type="button"
            onClick={() => go(page + 1)}
            disabled={page >= pages.length - 1}
            className="rounded-full p-2.5 transition hover:bg-black/5 active:scale-90 disabled:opacity-30 dark:hover:bg-white/10"
            aria-label="Next page"
          >
            <ChevronRight className="size-5" />
          </button>
        </div>
        {!user && (
          <p className={cn('pb-2 text-center text-[11px]', t.muted)}>
            <Link to="/login" className="underline">
              Sign in
            </Link>{' '}
            to save your place.
          </p>
        )}
      </footer>
    </div>
  )
}
