import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Search } from 'lucide-react'
import { booksApi } from '../../api/endpoints'
import { errorMessage } from '../../api/client'
import type { BookSummary, Copy } from '../../api/types'
import { useDebounce } from '../../hooks/useDebounce'
import { useToast } from '../../hooks/toast'
import { cn } from '../../lib/cn'
import { Modal } from '../Modal'
import { BookCover } from '../BookCover'
import { Button, Field, Input, Spinner } from '../ui'

/** Find a title in the catalogue and add physical copies to it, without leaving the dashboard. */
export function AddCopyModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast()
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [book, setBook] = useState<BookSummary | null>(null)
  const [count, setCount] = useState(1)
  const [shelf, setShelf] = useState('')
  const [added, setAdded] = useState<{ book: BookSummary; copies: Copy[] } | null>(null)
  const term = useDebounce(q.trim(), 300)

  const results = useQuery({
    queryKey: ['books', 'pick', term],
    queryFn: ({ signal }) => booksApi.list({ q: term, size: 6 }, signal),
    enabled: open && term.length >= 2 && !book,
  })

  const add = useMutation({
    mutationFn: () => booksApi.addCopies(book!.id, { count, shelfLocation: shelf.trim() || null }),
    onSuccess: (copies) => {
      setAdded({ book: book!, copies })
      toast.success(`Added ${copies.length} cop${copies.length === 1 ? 'y' : 'ies'} of “${book!.title}”`)
      for (const k of [['book', book!.id], ['books'], ['dashboard']]) void qc.invalidateQueries({ queryKey: k })
    },
    onError: (e) => toast.error(e),
  })

  const close = () => {
    setQ('')
    setBook(null)
    setCount(1)
    setShelf('')
    setAdded(null)
    onClose()
  }

  if (added) {
    return (
      <Modal
        open={open}
        onClose={close}
        title="Copies added"
        size="sm"
        footer={
          <>
            <Link to={`/books/${added.book.id}`} onClick={close}>
              <Button variant="outline">Open the book</Button>
            </Link>
            <Button onClick={close}>Done</Button>
          </>
        }
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">
          “{added.book.title}” now has {added.copies.length} new cop{added.copies.length === 1 ? 'y' : 'ies'}. Label them with these barcodes:
        </p>
        <ul className="mt-3 flex flex-wrap gap-2">
          {added.copies.map((c) => (
            <li key={c.id} className="rounded-md bg-slate-100 px-2 py-1 font-mono text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              {c.barcode}
            </li>
          ))}
        </ul>
      </Modal>
    )
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Add a physical copy"
      description="Find the title, then say how many copies arrived."
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button loading={add.isPending} disabled={!book} onClick={() => add.mutate()}>
            Add copies
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {book ? (
          <div className="flex items-center gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <span className="w-9 shrink-0">
              <BookCover title={book.title} coverUrl={book.coverUrl} size="sm" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-slate-900 dark:text-white">{book.title}</span>
              <span className="block text-xs text-slate-500">
                {book.totalCopies} cop{book.totalCopies === 1 ? 'y' : 'ies'} today
              </span>
            </span>
            <Button size="sm" variant="ghost" onClick={() => setBook(null)}>
              Change
            </Button>
          </div>
        ) : (
          <Field label="Title, author or ISBN">
            {(id) => (
              <div>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                  <Input id={id} type="search" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" autoComplete="off" />
                </div>
                {term.length >= 2 && (
                  <div className="mt-2" aria-live="polite">
                    {results.isLoading ? (
                      <Spinner className="mx-auto my-3 size-5" />
                    ) : results.isError ? (
                      <p className="text-sm text-rose-600">{errorMessage(results.error)}</p>
                    ) : results.data?.content.length === 0 ? (
                      <p className="text-sm text-slate-500">
                        No title matches. <Link to="/books/new" className="font-medium text-indigo-600 hover:underline" onClick={close}>Register it as a new book</Link>
                      </p>
                    ) : (
                      <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                        {results.data?.content.map((b) => (
                          <li key={b.id}>
                            <button
                              type="button"
                              onClick={() => setBook(b)}
                              className={cn('flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none dark:hover:bg-slate-800/60 dark:focus-visible:bg-slate-800/60')}
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium text-slate-900 dark:text-white">{b.title}</span>
                                <span className="block truncate text-xs text-slate-500">
                                  {b.authors} · {b.totalCopies} cop{b.totalCopies === 1 ? 'y' : 'ies'}
                                </span>
                              </span>
                              <Check className="size-4 text-slate-300" aria-hidden />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}
          </Field>
        )}
        <Field label="How many copies" hint="Barcodes are created for you">
          {(id) => (
            <Input id={id} type="number" min={1} max={50} value={count} onChange={(e) => setCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} />
          )}
        </Field>
        <Field label="Shelf location (optional)">
          {(id) => <Input id={id} placeholder="e.g. A3-12" value={shelf} onChange={(e) => setShelf(e.target.value)} />}
        </Field>
      </div>
    </Modal>
  )
}
