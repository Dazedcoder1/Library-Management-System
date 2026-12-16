import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BookCheck, BookOpenText, Flame, Heart, Highlighter, Trash2 } from 'lucide-react'
import { highlightsApi, readingApi } from '../api/endpoints'
import type { Highlight, Reading } from '../api/types'
import { useToast } from '../hooks/toast'
import { formatDate, formatRelative } from '../lib/format'
import { BookCover } from '../components/BookCover'
import { Reveal } from '../components/Reveal'
import { Button, Card, EmptyState, PageHeader, Skeleton, Tabs } from '../components/ui'
import { GoalCard } from '../components/GoalCard'

function ReadingRow({ r, onRemove }: { r: Reading; onRemove: () => void }) {
  return (
    <li className="flex items-center gap-4 p-4">
      <Link to={`/books/${r.bookId}`} className="w-12 shrink-0">
        <BookCover title={r.title} authors={r.authors} coverUrl={r.coverUrl} size="sm" />
      </Link>
      <div className="min-w-0 flex-1">
        <Link to={`/books/${r.bookId}`} className="block truncate text-sm font-semibold text-slate-900 hover:text-indigo-600 dark:text-white dark:hover:text-indigo-300">
          {r.title}
        </Link>
        <p className="truncate text-xs text-slate-500 dark:text-slate-400">{r.authors}</p>
        {r.finishedAt ? (
          <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">Finished {formatDate(r.finishedAt)}</p>
        ) : (
          <div className="mt-2 flex items-center gap-2">
            <div className="h-1.5 max-w-48 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div className="animate-grow-x h-full origin-left rounded-full bg-indigo-500" style={{ width: `${r.percent}%` }} />
            </div>
            <span className="text-[11px] tabular-nums text-slate-500">{Math.round(r.percent)}% · {formatRelative(r.updatedAt)}</span>
          </div>
        )}
      </div>
      <Link to={`/books/${r.bookId}/read`}>
        <Button size="sm" variant={r.finishedAt ? 'outline' : 'primary'}>
          <BookOpenText className="size-4" /> {r.finishedAt ? 'Read again' : 'Continue'}
        </Button>
      </Link>
      <button
        type="button"
        onClick={onRemove}
        className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-rose-500 dark:hover:bg-slate-800"
        aria-label={`Remove ${r.title} from my reading`}
      >
        <Trash2 className="size-4" />
      </button>
    </li>
  )
}

/** Every passage the member marked, newest first, grouped by book, each opening the reader at its place. */
function HighlightsList({ items }: { items: Highlight[] }) {
  const books = new Map<number, Highlight[]>()
  for (const h of items) books.set(h.bookId, [...(books.get(h.bookId) ?? []), h])
  return (
    <div className="divide-y divide-slate-100 dark:divide-slate-800">
      {[...books.values()].map((list) => (
        <section key={list[0].bookId} className="p-5">
          <Link to={`/books/${list[0].bookId}`} className="text-sm font-semibold text-slate-900 hover:underline dark:text-white">
            {list[0].title}
          </Link>
          <p className="text-xs text-slate-500">{list[0].authors}</p>
          <ul className="mt-3 space-y-3">
            {list.map((h) => (
              <li key={h.id}>
                <Link
                  to={`/books/${h.bookId}/read?at=${h.startBlock}`}
                  className={`hl hl-${h.color} block rounded-md px-3 py-2 font-serif text-[15px] leading-relaxed text-slate-800 transition hover:brightness-95 dark:text-slate-100`}
                >
                  “{h.quote}”
                </Link>
                {h.note && <p className="mt-1 pl-3 text-sm text-slate-600 dark:text-slate-400">{h.note}</p>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

type Tab = 'reading' | 'finished' | 'saved' | 'highlights'

export default function ShelfPage() {
  const toast = useToast()
  const qc = useQueryClient()
  const [tab, setTab] = useState<Tab>('reading')
  const reading = useQuery({ queryKey: ['my-reading'], queryFn: readingApi.mine })
  const favorites = useQuery({ queryKey: ['my-favorites'], queryFn: readingApi.favorites })
  const marks = useQuery({ queryKey: ['highlights', 'all'], queryFn: () => highlightsApi.all(), enabled: tab === 'highlights' })
  const rows = reading.data ?? []
  const inProgress = rows.filter((r) => !r.finishedAt)
  const finished = rows.filter((r) => r.finishedAt)

  const remove = async (r: Reading) => {
    try {
      await readingApi.remove(r.bookId)
      qc.setQueryData<Reading[]>(['my-reading'], (old) => old?.filter((x) => x.bookId !== r.bookId))
      void qc.invalidateQueries({ queryKey: ['my-stats'] })
      toast.success('Removed from your reading')
    } catch (e) {
      toast.error(e)
    }
  }

  const unsave = async (id: number) => {
    try {
      await readingApi.favorite(id, false)
      void qc.invalidateQueries({ queryKey: ['my-favorites'] })
      void qc.invalidateQueries({ queryKey: ['my-stats'] })
    } catch (e) {
      toast.error(e)
    }
  }

  const list = tab === 'reading' ? inProgress : finished

  return (
    <>
      <PageHeader title="My shelf" description="Books you're reading, books you've finished and books you saved for later." />
      <GoalCard />
      <div className="mt-8">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'reading', label: 'Reading', count: inProgress.length },
            { value: 'finished', label: 'Finished', count: finished.length },
            { value: 'saved', label: 'Saved', count: favorites.data?.length ?? 0 },
            { value: 'highlights', label: 'Highlights', count: marks.data?.length },
          ]}
        />
      </div>
      <Card className="mt-4">
        {tab === 'highlights' ? (
          marks.isLoading ? (
            <Skeleton className="m-4 h-40" />
          ) : marks.data?.length ? (
            <HighlightsList items={marks.data} />
          ) : (
            <EmptyState
              icon={<Highlighter className="size-5" />}
              title="No highlights yet"
              description="Select any words while reading to highlight them or add a note."
            />
          )
        ) : tab === 'saved' ? (
          favorites.isLoading ? (
            <Skeleton className="m-4 h-40" />
          ) : favorites.data?.length ? (
            <div className="grid grid-cols-2 gap-5 p-5 sm:grid-cols-4 lg:grid-cols-6">
              {favorites.data.map((b, i) => (
                <Reveal key={b.id} delay={Math.min(i, 12) * 40} className="group relative">
                  <Link to={`/books/${b.id}`} className="block transition duration-200 group-hover:-translate-y-1">
                    <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} />
                    <p className="mt-2 line-clamp-2 text-sm font-medium text-slate-900 dark:text-slate-100">{b.title}</p>
                    <p className="truncate text-xs text-slate-500">{b.authors}</p>
                  </Link>
                  <button
                    type="button"
                    onClick={() => unsave(b.id)}
                    className="absolute right-2 top-2 rounded-full bg-white/90 p-1.5 text-rose-500 shadow transition hover:scale-110 dark:bg-slate-900/90"
                    aria-label={`Remove ${b.title} from saved`}
                  >
                    <Heart className="size-4 fill-current" />
                  </button>
                </Reveal>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={<Heart className="size-5" />}
              title="Nothing saved yet"
              description="Tap Save on any book to keep it here for later."
              action={
                <Link to="/discover">
                  <Button variant="outline">Find a book</Button>
                </Link>
              }
            />
          )
        ) : reading.isLoading ? (
          <Skeleton className="m-4 h-40" />
        ) : list.length ? (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {list.map((r) => (
              <ReadingRow key={r.bookId} r={r} onRemove={() => remove(r)} />
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={tab === 'reading' ? <Flame className="size-5" /> : <BookCheck className="size-5" />}
            title={tab === 'reading' ? 'No books on the go' : 'No finished books yet'}
            description={
              tab === 'reading'
                ? 'Open any classic from Project Gutenberg and press Read now. Your place is saved as you go.'
                : 'Books you read to the end show up here.'
            }
            action={
              <Link to="/discover">
                <Button variant="outline">Find something to read</Button>
              </Link>
            }
          />
        )}
      </Card>
    </>
  )
}
