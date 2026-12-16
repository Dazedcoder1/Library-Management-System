import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowUp, Sparkles } from 'lucide-react'
import { librarianApi } from '../api/endpoints'
import type { BookSummary, LibrarianMessage } from '../api/types'
import { errorMessage } from '../api/client'
import { useAuth } from '../hooks/auth'
import { cn } from '../lib/cn'
import { BookTile } from '../components/BookTile'
import { Button, Card, EmptyState, PageHeader, Skeleton, Textarea } from '../components/ui'

interface Turn extends LibrarianMessage {
  books?: BookSummary[]
  failed?: boolean
}

const STARTERS = [
  'A short mystery I can finish tonight',
  'Adventure stories for a 12-year-old',
  'Something like Pride and Prejudice',
  'Classic science fiction about space',
]

/** Hook for the nav and other pages: is the librarian there to ask? */
export function useLibrarian() {
  return useQuery({ queryKey: ['librarian'], queryFn: librarianApi.status, staleTime: 10 * 60_000, retry: false })
}

export default function LibrarianPage() {
  const { user, isAdmin } = useAuth()
  const status = useLibrarian()
  const [turns, setTurns] = useState<Turn[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [turns, busy])

  const ask = async (text: string) => {
    const question = text.trim()
    if (!question || busy) return
    const history: Turn[] = [...turns.filter((t) => !t.failed), { role: 'user', text: question }]
    setTurns(history)
    setDraft('')
    setBusy(true)
    try {
      const answer = await librarianApi.ask(history.slice(-10).map(({ role, text: t }) => ({ role, text: t })))
      setTurns((now) => [...now, { role: 'assistant', text: answer.reply, books: answer.books }])
    } catch (e) {
      setTurns((now) => [...now, { role: 'assistant', text: errorMessage(e), failed: true }])
    } finally {
      setBusy(false)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void ask(draft)
  }

  if (status.isLoading) return <Skeleton className="h-96" />

  if (!status.data?.enabled) {
    return (
      <>
        <PageHeader title="Ask a librarian" />
        <Card>
          <EmptyState
            icon={<Sparkles className="size-5" />}
            title="The AI librarian is off"
            description={
              isAdmin
                ? 'It answers with your own Anthropic API key, which is billed for each question. Add ANTHROPIC_API_KEY to the server settings to switch it on.'
                : "This library hasn't switched it on. You can still browse and search the catalogue."
            }
            action={
              <Link to="/catalogue">
                <Button variant="outline">Browse books</Button>
              </Link>
            }
          />
        </Card>
      </>
    )
  }

  const keywordsOnly = status.data.keywordsOnly

  return (
    <div className="mx-auto flex max-w-3xl flex-col">
      <PageHeader
        title="Ask a librarian"
        description="Describe what you're in the mood for and get books from this library's shelves."
      />
      {keywordsOnly && (
        <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          On this demo the librarian only matches the words you type against the catalogue. A real library can switch on AI answers with its own
          Anthropic account.
        </p>
      )}

      <div className="space-y-5">
        {turns.length === 0 && (
          <div className="animate-fade-up rounded-2xl border border-dashed border-slate-300 p-6 text-center dark:border-slate-700">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-fuchsia-500 text-white shadow-lg shadow-indigo-500/30">
              <Sparkles className="size-6" />
            </div>
            <p className="mt-3 font-medium text-slate-900 dark:text-white">What would you like to read?</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {STARTERS.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={!user}
                  onClick={() => void ask(s)}
                  className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 transition hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-500/50"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((t, i) => (
          <div key={i} className={cn('animate-fade-up flex', t.role === 'user' ? 'justify-end' : 'justify-start')}>
            <div className={cn('max-w-full', t.role === 'user' ? 'max-w-[85%]' : 'w-full')}>
              <div
                className={cn(
                  'whitespace-pre-line rounded-2xl px-4 py-2.5 text-sm leading-relaxed',
                  t.role === 'user'
                    ? 'rounded-br-md bg-indigo-600 text-white'
                    : t.failed
                      ? 'rounded-bl-md bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300'
                      : 'rounded-bl-md bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100',
                )}
              >
                {t.text}
              </div>
              {t.books && t.books.length > 0 && (
                <div className="mt-3 grid grid-cols-3 gap-4 sm:grid-cols-6">
                  {t.books.map((b, j) => (
                    <BookTile key={b.id} book={b} className="animate-fade-up" style={{ animationDelay: `${j * 60}ms` }} />
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}

        {busy && (
          <div className="flex gap-1.5 px-2" aria-label="The librarian is thinking">
            {[0, 1, 2].map((i) => (
              <span key={i} className="size-2 animate-bounce rounded-full bg-indigo-400" style={{ animationDelay: `${i * 150}ms` }} />
            ))}
          </div>
        )}
        <div ref={end} />
      </div>

      {user ? (
        <form onSubmit={submit} className="sticky bottom-20 mt-6 lg:bottom-4">
          <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-900">
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void ask(draft)
                }
              }}
              rows={1}
              maxLength={1000}
              placeholder="Ask for a book, an author or a mood…"
              aria-label="Your question"
              className="max-h-40 min-h-10 flex-1 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
            />
            <Button type="submit" size="sm" disabled={!draft.trim()} loading={busy} aria-label="Send">
              <ArrowUp className="size-4" />
            </Button>
          </div>
          {status.data.dailyLimit && (
            <p className="mt-1.5 text-center text-[11px] text-slate-500">Up to {status.data.dailyLimit} questions a day. Answers can be wrong, so check the book page.</p>
          )}
        </form>
      ) : (
        <p className="mt-6 text-center text-sm text-slate-500">
          <Link to="/login?next=/ask" className="font-medium text-indigo-600 hover:underline dark:text-indigo-300">
            Sign in
          </Link>{' '}
          to ask the librarian.
        </p>
      )}
    </div>
  )
}
