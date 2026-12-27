import { SaveOfflineButton } from '../components/OfflineBits'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, BookMarked, BookOpenCheck, BookOpenText, Building2, CalendarDays, ExternalLink, FileText, Globe, Hash, Heart, History, MessageSquareText, Pencil, Plus, RefreshCcw, ShoppingBag, Trash2, Users } from 'lucide-react'
import { booksApi, holdsApi, readingApi } from '../api/endpoints'
import type { BookDetail, Copy, CopyCondition, CopyStatus, Review } from '../api/types'
import { ApiError, errorMessage } from '../api/client'
import { useAuth } from '../hooks/auth'
import { useToast } from '../hooks/toast'
import { usePrice } from '../hooks/settings'
import { daysUntil, formatDate, formatRelative } from '../lib/format'
import { BookCover } from '../components/BookCover'
import { BookFileCard, CoverUploadButton } from '../components/BookFiles'
import { StarInput, StarRating } from '../components/StarRating'
import { CONDITION_LABEL, CopyStatusBadge, HoldStatusBadge } from '../components/StatusBadge'
import { ConfirmButton } from '../components/ConfirmButton'
import { Modal } from '../components/Modal'
import { RenewDialog } from '../components/RenewDialog'
import { Avatar } from '../components/Avatar'
import { cn } from '../lib/cn'
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Select,
  Skeleton,
  Table,
  Td,
  Textarea,
  Th,
} from '../components/ui'

function Meta({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode }) {
  if (value === null || value === undefined || value === '') return null
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 text-slate-400">{icon}</span>
      <div>
        <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
        <p className="text-sm font-medium text-slate-800 dark:text-slate-200">{value}</p>
      </div>
    </div>
  )
}

function BorrowPanel({ book }: { book: BookDetail }) {
  const { user, isStaff } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['book', book.id] })
    void qc.invalidateQueries({ queryKey: ['me'] })
    void qc.invalidateQueries({ queryKey: ['books'] })
  }

  const place = useMutation({
    mutationFn: () => holdsApi.place(book.id),
    onSuccess: (h) => {
      toast.success(h.status === 'READY' ? 'A copy is set aside for you. Pick it up at the desk.' : `You're #${h.position} in the queue.`)
      refresh()
    },
    onError: (e) => toast.error(e),
  })
  const cancel = useMutation({
    mutationFn: (id: number) => holdsApi.cancel(id),
    onSuccess: () => {
      toast.success('Hold cancelled')
      refresh()
    },
    onError: (e) => toast.error(e),
  })
  const [renewing, setRenewing] = useState(false)

  const available = book.availableCopies > 0

  // A book with no paper copies that opens in the reader is an online edition: nothing to borrow or reserve.
  if (book.totalCopies === 0 && book.readable && !book.myLoan && !book.myHold) {
    return (
      <Card className="p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">Free to read online</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">The whole book opens right here, no borrowing needed.</p>
          </div>
          <span className="size-3 rounded-full bg-emerald-500 ring-4 ring-emerald-500/20" />
        </div>
        <Link to={`/books/${book.id}/read`} className="mt-4 block">
          <Button className="w-full">
            <BookOpenText className="size-4" /> Read now
          </Button>
        </Link>
      </Card>
    )
  }

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            {available ? 'Available now' : book.totalCopies === 0 ? 'Not in stock' : 'All copies on loan'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {book.availableCopies} of {book.totalCopies} copies on the shelf
            {book.holdQueueLength > 0 && ` · ${book.holdQueueLength} waiting`}
          </p>
        </div>
        <span className={available ? 'size-3 rounded-full bg-emerald-500 ring-4 ring-emerald-500/20' : 'size-3 rounded-full bg-amber-500 ring-4 ring-amber-500/20'} />
      </div>

      <div className="mt-4 space-y-3">
        {book.myLoan && (
          <div className="rounded-lg bg-sky-50 p-3 text-sm dark:bg-sky-500/10">
            <p className="font-medium text-sky-900 dark:text-sky-200">You have this book</p>
            <p className="text-sky-800/80 dark:text-sky-300/80">
              {book.myLoan.overdue
                ? `Overdue by ${book.myLoan.daysOverdue} day${book.myLoan.daysOverdue === 1 ? '' : 's'}`
                : `Due ${formatDate(book.myLoan.dueAt)} (${formatRelative(book.myLoan.dueAt)})`}
            </p>
            {book.myLoan.canRenew && (
              <Button size="sm" variant="outline" className="mt-2" onClick={() => setRenewing(true)}>
                <RefreshCcw className="size-3.5" /> Renew
              </Button>
            )}
            {!book.myLoan.canRenew && book.myLoan.renewBlockedReason && (
              <p className="mt-1 text-xs text-sky-800/80 dark:text-sky-300/80">{book.myLoan.renewBlockedReason}</p>
            )}
            <RenewDialog loan={renewing ? book.myLoan : null} onClose={() => setRenewing(false)} />
          </div>
        )}

        {book.myHold && (
          <div className="rounded-lg bg-violet-50 p-3 text-sm dark:bg-violet-500/10">
            <div className="flex items-center justify-between gap-2">
              <p className="font-medium text-violet-900 dark:text-violet-200">Your hold</p>
              <HoldStatusBadge status={book.myHold.status} position={book.myHold.position} />
            </div>
            {book.myHold.status === 'READY' && book.myHold.expiresAt && (
              <p className="mt-1 text-violet-800/80 dark:text-violet-300/80">Pick it up by {formatDate(book.myHold.expiresAt)}.</p>
            )}
            <Button size="sm" variant="ghost" className="mt-1 -ml-2" loading={cancel.isPending} onClick={() => cancel.mutate(book.myHold!.id)}>
              Cancel hold
            </Button>
          </div>
        )}

        {!book.myLoan && !book.myHold && (
          <>
            {user ? (
              <Button className="w-full" loading={place.isPending} disabled={book.totalCopies === 0} onClick={() => place.mutate()}>
                <BookMarked className="size-4" /> {available ? 'Reserve for pickup' : 'Place a hold'}
              </Button>
            ) : (
              <Button className="w-full" onClick={() => navigate(`/login?next=/books/${book.id}`)}>
                Sign in to borrow
              </Button>
            )}
            <p className="text-center text-xs text-slate-500 dark:text-slate-400">
              {available ? "We'll set a copy aside for you at the desk." : "We'll let you know when a copy comes back."}
            </p>
          </>
        )}

        {isStaff && (
          <Link to={`/circulation?barcode=${book.copies.find((c) => c.status === 'AVAILABLE')?.barcode ?? ''}`} className="block">
            <Button variant="outline" className="w-full">
              <BookOpenCheck className="size-4" /> Check out at the desk
            </Button>
          </Link>
        )}
      </div>
    </Card>
  )
}

const EDITABLE_STATUSES: CopyStatus[] = ['AVAILABLE', 'DAMAGED', 'LOST', 'WITHDRAWN']

function CopiesCard({ book }: { book: BookDetail }) {
  const toast = useToast()
  const qc = useQueryClient()
  const [addOpen, setAddOpen] = useState(false)
  const [count, setCount] = useState(1)
  const [shelf, setShelf] = useState('')
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['book', book.id] })
    void qc.invalidateQueries({ queryKey: ['books'] })
  }

  const add = useMutation({
    mutationFn: () => booksApi.addCopies(book.id, { count, shelfLocation: shelf || null }),
    onSuccess: (copies) => {
      toast.success(`Added ${copies.length} cop${copies.length === 1 ? 'y' : 'ies'}`)
      setAddOpen(false)
      refresh()
    },
    onError: (e) => toast.error(e),
  })
  const updateCopy = useMutation({
    mutationFn: ({ copy, status, condition }: { copy: Copy; status?: CopyStatus; condition?: CopyCondition }) =>
      booksApi.updateCopy(copy.id, status ? { status } : { condition }),
    onSuccess: () => {
      toast.success('Copy updated')
      refresh()
    },
    onError: (e) => toast.error(e),
  })

  return (
    <Card>
      <CardHeader
        title="Copies"
        description={`${book.totalCopies} total · ${book.availableCopies} available`}
        action={
          <div className="flex flex-wrap gap-2">
            <Link to={`/circulation?tab=ALL&book=${book.id}`}>
              <Button size="sm" variant="ghost">
                <History className="size-4" /> Loan history
              </Button>
            </Link>
            <Button size="sm" variant="outline" onClick={() => setAddOpen(true)}>
              <Plus className="size-4" /> Add copies
            </Button>
          </div>
        }
      />
      {book.copies.length === 0 ? (
        <EmptyState title="No copies yet" description="Add a copy so members can borrow this book." />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Barcode</Th>
              <Th>Status</Th>
              <Th className="hidden sm:table-cell">Shelf</Th>
              <Th className="hidden md:table-cell">Condition</Th>
              <Th className="hidden md:table-cell">Due</Th>
              <Th className="text-right">Actions</Th>
            </tr>
          </thead>
          <tbody>
            {book.copies.map((c) => (
              <tr key={c.id}>
                <Td className="font-mono text-xs">{c.barcode}</Td>
                <Td>
                  <CopyStatusBadge status={c.status} />
                </Td>
                <Td className="hidden sm:table-cell">{c.shelfLocation ?? '—'}</Td>
                <Td className="hidden md:table-cell">
                  <Select
                    aria-label={`Condition of copy ${c.barcode}`}
                    value={c.condition}
                    className="h-8 w-24 text-xs"
                    onChange={(e) => updateCopy.mutate({ copy: c, condition: e.target.value as CopyCondition })}
                  >
                    {Object.entries(CONDITION_LABEL).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </Select>
                </Td>
                <Td className="hidden md:table-cell">{c.dueAt ? formatDate(c.dueAt) : '—'}</Td>
                <Td className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    {c.status !== 'ON_LOAN' && c.status !== 'ON_HOLD_SHELF' && (
                      <Select
                        aria-label={`Status of copy ${c.barcode}`}
                        value={c.status}
                        className="h-8 w-36 text-xs"
                        onChange={(e) => updateCopy.mutate({ copy: c, status: e.target.value as CopyStatus })}
                      >
                        {EDITABLE_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s.charAt(0) + s.slice(1).toLowerCase()}
                          </option>
                        ))}
                      </Select>
                    )}
                    {c.status !== 'ON_LOAN' && (
                      <ConfirmButton
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete copy ${c.barcode}`}
                        title="Delete copy"
                        message={`Delete copy ${c.barcode}? This can't be undone.`}
                        confirmLabel="Delete"
                        onConfirm={async () => {
                          try {
                            await booksApi.removeCopy(c.id)
                            toast.success('Copy deleted')
                            refresh()
                          } catch (e) {
                            toast.error(e)
                          }
                        }}
                      >
                        <Trash2 className="size-4 text-rose-500" />
                      </ConfirmButton>
                    )}
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add copies"
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button loading={add.isPending} onClick={() => add.mutate()}>
              Add
            </Button>
          </>
        }
      >
        <div className="space-y-4">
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
    </Card>
  )
}

function ReviewsCard({ book }: { book: BookDetail }) {
  const { user, isStaff } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const reviews = useQuery({ queryKey: ['book', book.id, 'reviews'], queryFn: () => booksApi.reviews(book.id) })
  const [rating, setRating] = useState(book.myReview?.rating ?? 0)
  const [comment, setComment] = useState(book.myReview?.comment ?? '')
  const [editing, setEditing] = useState(false)

  const save = useMutation({
    mutationFn: () => booksApi.review(book.id, { rating, comment: comment.trim() || undefined }),
    onSuccess: () => {
      toast.success('Thanks for your review!')
      setEditing(false)
      void qc.invalidateQueries({ queryKey: ['book', book.id] })
    },
    onError: (e) => toast.error(e),
  })

  const remove = async (r: Review) => {
    try {
      await booksApi.removeReview(r.id)
      toast.success('Review removed')
      if (r.mine) {
        setRating(0)
        setComment('')
      }
      void qc.invalidateQueries({ queryKey: ['book', book.id] })
    } catch (e) {
      toast.error(e)
    }
  }

  const canWrite = user?.role === 'MEMBER'
  const showForm = canWrite && (!book.myReview || editing)

  return (
    <Card>
      <CardHeader
        title="Reviews"
        description={
          book.ratingCount > 0 ? (
            <span className="inline-flex items-center gap-2">
              <StarRating value={book.averageRating} /> {book.averageRating.toFixed(1)} from {book.ratingCount} rating
              {book.ratingCount === 1 ? '' : 's'}
            </span>
          ) : (
            'No ratings yet'
          )
        }
      />
      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {showForm && (
          <form
            className="space-y-3 px-5 py-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (rating < 1) {
                toast.error('Pick a star rating first')
                return
              }
              save.mutate()
            }}
          >
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">{book.myReview ? 'Edit your review' : 'Rate this book'}</p>
            <StarInput value={rating} onChange={setRating} />
            <Textarea
              aria-label="Your review"
              placeholder="What did you think? (optional)"
              value={comment}
              maxLength={2000}
              onChange={(e) => setComment(e.target.value)}
            />
            <div className="flex gap-2">
              <Button type="submit" size="sm" loading={save.isPending}>
                {book.myReview ? 'Save changes' : 'Post review'}
              </Button>
              {editing && (
                <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        )}
        {!user && (
          <p className="px-5 py-4 text-sm text-slate-500">
            <Link to={`/login?next=/books/${book.id}`} className="font-medium text-indigo-600 dark:text-indigo-400">
              Sign in
            </Link>{' '}
            to rate this book.
          </p>
        )}
        {reviews.isLoading && (
          <div className="space-y-3 px-5 py-4">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        )}
        {reviews.data?.length === 0 && !showForm && (
          <EmptyState icon={<MessageSquareText className="size-5" />} title="No reviews yet" description="Be the first to share what you thought." />
        )}
        {reviews.data?.map((r) => (
          <div key={r.id} className="flex gap-3 px-5 py-4">
            <Avatar name={r.memberName} className="size-8" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{r.memberName}</p>
                {r.mine && <Badge tone="indigo">You</Badge>}
                <StarRating value={r.rating} />
                <span className="text-xs text-slate-400">{formatRelative(r.createdAt)}</span>
              </div>
              {r.comment && <p className="mt-1 whitespace-pre-line text-sm text-slate-600 dark:text-slate-300">{r.comment}</p>}
              {(r.mine || isStaff) && (
                <div className="mt-1 flex gap-3 text-xs">
                  {r.mine && (
                    <button type="button" className="font-medium text-indigo-600 dark:text-indigo-400" onClick={() => setEditing(true)}>
                      Edit
                    </button>
                  )}
                  <button type="button" className="font-medium text-rose-600 dark:text-rose-400" onClick={() => remove(r)}>
                    Delete
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </Card>
  )
}

function SimilarBooks({ id }: { id: number }) {
  const similar = useQuery({ queryKey: ['book', id, 'similar'], queryFn: () => booksApi.similar(id) })
  if (!similar.data?.length) return null
  return (
    <section className="mt-10">
      <h2 className="mb-4 text-lg font-semibold text-slate-900 dark:text-white">You might also like</h2>
      <div className="grid grid-cols-3 gap-4 sm:grid-cols-4 md:grid-cols-6">
        {similar.data.map((b) => (
          <Link key={b.id} to={`/books/${b.id}`} className="group">
            <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} size="sm" className="transition group-hover:-translate-y-1" />
            <p translate="no" className="mt-2 line-clamp-2 text-xs font-medium text-slate-700 group-hover:text-indigo-600 dark:text-slate-300">{b.title}</p>
          </Link>
        ))}
      </div>
    </section>
  )
}

export default function BookDetailPage() {
  const { id } = useParams()
  const bookId = Number(id)
  const { isStaff } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const book = useQuery({ queryKey: ['book', bookId], queryFn: () => booksApi.get(bookId), enabled: Number.isFinite(bookId) })

  if (book.isLoading) {
    return (
      <div className="grid grid-cols-1 gap-8 md:grid-cols-[240px_minmax(0,1fr)]">
        <Skeleton className="aspect-[2/3] w-full" />
        <div className="space-y-3">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-32 w-full" />
        </div>
      </div>
    )
  }

  if (book.isError || !book.data) {
    const notFound = book.error instanceof ApiError && book.error.status === 404
    return (
      <Card>
        <EmptyState
          title={notFound ? 'Book not found' : "Couldn't load this book"}
          description={notFound ? 'It may have been removed from the catalogue.' : errorMessage(book.error)}
          action={
            <Link to="/catalogue">
              <Button>Back to catalogue</Button>
            </Link>
          }
        />
      </Card>
    )
  }

  const b = book.data
  const dueSoon = b.myLoan && !b.myLoan.overdue && daysUntil(b.myLoan.dueAt) <= 2

  return (
    <div key={b.id}>
      <button
        type="button"
        onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/catalogue'))}
        className="mb-5 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
      >
        <ArrowLeft className="size-4" /> Back
      </button>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[260px_minmax(0,1fr)_300px]">
        <div className="mx-auto w-48 sm:w-56 lg:w-full">
          <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} size="lg" className="shadow-xl" />
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {b.genre && <Badge tone="indigo">{b.genre}</Badge>}
            {dueSoon && <Badge tone="amber">Due soon</Badge>}
            {b.myLoan?.overdue && <Badge tone="red">Overdue</Badge>}
          </div>
          <h1 translate="no" className="mt-3 text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">{b.title}</h1>
          {b.subtitle && <p className="mt-1 text-lg text-slate-600 dark:text-slate-300">{b.subtitle}</p>}
          <p className="mt-2 text-slate-600 dark:text-slate-300">
            by <span className="font-medium text-slate-900 dark:text-white">{b.authors}</span>
          </p>
          {b.ratingCount > 0 && (
            <div className="mt-3 flex items-center gap-2 text-sm text-slate-500">
              <StarRating value={b.averageRating} size="md" />
              <span>
                {b.averageRating.toFixed(1)} · {b.ratingCount} rating{b.ratingCount === 1 ? '' : 's'}
              </span>
            </div>
          )}

          <ReadBar book={b} />

          {isStaff && (
            <div className="mt-5 flex flex-wrap gap-2">
              <Link to={`/books/${b.id}/edit`}>
                <Button variant="outline" size="sm">
                  <Pencil className="size-4" /> Edit details
                </Button>
              </Link>
              <CoverUploadButton book={b} />
              <ConfirmButton
                variant="outline"
                size="sm"
                title="Delete this book?"
                message={`"${b.title}" and all of its copies will be removed from the catalogue. This can't be undone.`}
                confirmLabel="Delete book"
                onConfirm={async () => {
                  try {
                    await booksApi.remove(b.id)
                    toast.success('Book deleted')
                    void qc.invalidateQueries({ queryKey: ['books'] })
                    navigate('/catalogue')
                  } catch (e) {
                    toast.error(e)
                  }
                }}
              >
                <Trash2 className="size-4 text-rose-500" /> Delete
              </ConfirmButton>
            </div>
          )}

          {b.description && (
            <p className="mt-6 whitespace-pre-line leading-relaxed text-slate-700 dark:text-slate-300">{b.description}</p>
          )}

          <div className="mt-6 grid grid-cols-2 gap-4 rounded-xl border border-slate-200 p-4 sm:grid-cols-3 dark:border-slate-800">
            <Meta icon={<Building2 className="size-4" />} label="Publisher" value={b.publisher} />
            <Meta icon={<CalendarDays className="size-4" />} label="Published" value={b.publishedYear} />
            <Meta icon={<FileText className="size-4" />} label="Pages" value={b.pages} />
            <Meta icon={<Globe className="size-4" />} label="Language" value={b.language} />
            <Meta icon={<Hash className="size-4" />} label="ISBN" value={b.isbn} />
            <Meta icon={<Users className="size-4" />} label="Waiting" value={b.holdQueueLength > 0 ? `${b.holdQueueLength} in queue` : null} />
          </div>

          {b.tags.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {b.tags.map((t) => (
                <Link key={t} to={`/catalogue?q=${encodeURIComponent(t)}`}>
                  <Badge className="hover:ring-indigo-300">#{t}</Badge>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-4">
          <PricePanel book={b} />
          <BorrowPanel book={b} />
          <BookFileCard book={b} />
        </div>
      </div>

      <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {isStaff && (
          <div className="lg:col-span-2">
            <CopiesCard book={b} />
          </div>
        )}
        <div className="lg:col-span-2">
          <ReviewsCard key={b.myReview?.id ?? 'new'} book={b} />
        </div>
      </div>

      <SimilarBooks id={b.id} />
    </div>
  )
}

/** A paid book's price, with the shop link staff set, or a plain "free to read" note for free books. */
function PricePanel({ book }: { book: BookDetail }) {
  const price = usePrice()
  if (book.price == null) {
    if (!book.readable) return null
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-100">
        <BookOpenText className="size-5 shrink-0" />
        <p>
          <span className="font-semibold">Free to read.</span> This book is in the public domain, so you can read all of it here.
        </p>
      </div>
    )
  }
  const shop = book.buyUrl && /^https:\/\//i.test(book.buyUrl) ? book.buyUrl : null
  return (
    <Card className="overflow-hidden border-amber-200 dark:border-amber-500/30">
      <div className="bg-gradient-to-br from-amber-50 to-orange-50 p-5 dark:from-amber-500/10 dark:to-orange-500/10">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
          <ShoppingBag className="size-3.5" /> Paid book
        </p>
        <p className="mt-1 text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">{price(book.price)}</p>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          {shop ? 'Buy your own copy from the shop, or borrow one from the library below.' : 'Ask at the desk to buy a copy, or borrow one from the library below.'}
        </p>
        {shop && (
          <a href={shop} target="_blank" rel="noopener noreferrer" className="mt-4 block">
            <Button className="w-full bg-amber-500 text-amber-950 hover:bg-amber-400">
              <ShoppingBag className="size-4" /> Buy this book <ExternalLink className="size-3.5" />
            </Button>
          </a>
        )}
      </div>
      <Link to="/paid" className="block border-t border-amber-200/70 px-5 py-2.5 text-xs font-medium text-amber-800 hover:bg-amber-50 dark:border-amber-500/20 dark:text-amber-200 dark:hover:bg-amber-500/10">
        More paid books →
      </Link>
    </Card>
  )
}

/** Read now, the reader's progress, and the favourite button. */
function ReadBar({ book }: { book: BookDetail }) {
  const { user } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [favorite, setFavorite] = useState(book.favorite)
  const [pop, setPop] = useState(false)
  const external = book.readUrl && /^https?:\/\//i.test(book.readUrl) ? book.readUrl : null
  const progress = book.myProgress

  const toggle = async () => {
    if (!user) {
      navigate(`/login?next=/books/${book.id}`)
      return
    }
    const next = !favorite
    setFavorite(next)
    if (next) {
      setPop(true)
      setTimeout(() => setPop(false), 450)
    }
    try {
      await readingApi.favorite(book.id, next)
      void qc.invalidateQueries({ queryKey: ['my-favorites'] })
      void qc.invalidateQueries({ queryKey: ['my-stats'] })
      toast.success(next ? 'Saved to your shelf' : 'Removed from your shelf')
    } catch (e) {
      setFavorite(!next)
      toast.error(e)
    }
  }

  return (
    <div className="mt-5 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {book.readable ? (
          <Link to={`/books/${book.id}/read`}>
            <Button size="lg" className="bg-emerald-600 shadow-emerald-600/20 hover:bg-emerald-500 dark:bg-emerald-600 dark:hover:bg-emerald-500">
              <BookOpenText className="size-4" />
              {progress && progress >= 98 ? 'Read again' : progress ? 'Continue reading' : 'Read now'}
            </Button>
          </Link>
        ) : (
          external && (
            <a
              href={external}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-11 items-center gap-2 rounded-lg bg-emerald-600 px-5 text-sm font-medium text-white shadow-sm transition hover:bg-emerald-500"
            >
              <BookOpenText className="size-4" /> Read free online
              <ExternalLink className="size-3.5 opacity-80" />
            </a>
          )
        )}
        <Button
          size="lg"
          variant="outline"
          onClick={toggle}
          aria-pressed={favorite}
          aria-label={favorite ? 'Remove from my shelf' : 'Save to my shelf'}
        >
          <Heart className={cn('size-4 transition', favorite && 'fill-rose-500 text-rose-500', pop && 'animate-heart-pop')} />
          {favorite ? 'Saved' : 'Save'}
        </Button>
        {book.readable && <SaveOfflineButton bookId={book.id} />}
        {book.readable && external && (
          <a href={external} target="_blank" rel="noopener noreferrer" className="text-xs text-slate-500 hover:underline dark:text-slate-400">
            Public domain edition from Project Gutenberg
          </a>
        )}
      </div>
      {progress != null && progress > 0 && (
        <div className="max-w-sm">
          <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{progress >= 98 ? 'Finished' : 'Your progress'}</span>
            <span className="tabular-nums">{Math.round(progress)}%</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div className="animate-grow-x h-full origin-left rounded-full bg-emerald-500" style={{ width: `${Math.min(100, progress)}%` }} />
          </div>
        </div>
      )}
    </div>
  )
}
