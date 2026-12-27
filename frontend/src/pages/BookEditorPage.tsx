import { ScanButton } from '../components/ScanButton'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Sparkles } from 'lucide-react'
import { booksApi, isbnApi } from '../api/endpoints'
import type { BookRequest, IsbnLookup } from '../api/types'
import { ApiError, errorMessage } from '../api/client'
import { useToast } from '../hooks/toast'
import { GENRES, LANGUAGES } from '../lib/constants'
import { BookCover } from '../components/BookCover'
import { Button, Card, Field, Input, PageHeader, Select, Skeleton, Textarea } from '../components/ui'
import { IsbnPreview, foundValues, type MetadataField } from '../components/IsbnPreview'
import { isIsbn } from '../lib/scanCodes'

interface FormState {
  isbn: string
  title: string
  subtitle: string
  authors: string
  publisher: string
  publishedYear: string
  genre: string
  language: string
  pages: string
  description: string
  coverUrl: string
  readUrl: string
  price: string
  buyUrl: string
  tags: string
  copies: string
  shelfLocation: string
}

const EMPTY: FormState = {
  isbn: '',
  title: '',
  subtitle: '',
  authors: '',
  publisher: '',
  publishedYear: '',
  genre: '',
  language: 'English',
  pages: '',
  description: '',
  coverUrl: '',
  readUrl: '',
  price: '',
  buyUrl: '',
  tags: '',
  copies: '1',
  shelfLocation: '',
}

function toNumber(v: string): number | null {
  const n = Number(v)
  return v.trim() && Number.isFinite(n) ? n : null
}

export default function BookEditorPage() {
  const { id } = useParams()
  const editing = id !== undefined
  const bookId = Number(id)
  const navigate = useNavigate()
  const toast = useToast()
  const qc = useQueryClient()
  const [form, setForm] = useState<FormState>(EMPTY)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [looking, setLooking] = useState(false)
  const [lookup, setLookup] = useState<IsbnLookup | null>(null)

  const existing = useQuery({ queryKey: ['book', bookId], queryFn: () => booksApi.get(bookId), enabled: editing })

  useEffect(() => {
    const b = existing.data
    if (!b) return
    setForm({
      isbn: b.isbn ?? '',
      title: b.title,
      subtitle: b.subtitle ?? '',
      authors: b.authors,
      publisher: b.publisher ?? '',
      publishedYear: b.publishedYear?.toString() ?? '',
      genre: b.genre ?? '',
      language: b.language ?? '',
      pages: b.pages?.toString() ?? '',
      description: b.description ?? '',
      coverUrl: b.coverUrl ?? '',
      readUrl: b.readUrl ?? '',
      price: b.price != null ? String(b.price) : '',
      buyUrl: b.buyUrl ?? '',
      tags: b.tags.join(', '),
      copies: '0',
      shelfLocation: '',
    })
  }, [existing.data])

  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  const fetchDetails = async (scanned?: string) => {
    const isbn = (scanned ?? form.isbn).trim()
    if (!isbn) {
      setErrors({ isbn: 'Enter an ISBN first' })
      return
    }
    if (!isIsbn(isbn)) {
      setErrors({ isbn: 'Check the digits: an ISBN has 10 or 13, and the last one is a check digit' })
      return
    }
    setErrors((e) => ({ ...e, isbn: '' }))
    setLooking(true)
    try {
      const result = await isbnApi.lookup(isbn)
      const duplicate = result.existing && result.existing.id !== (editing ? bookId : undefined)
      if (!result.found && !duplicate) {
        toast.info(`${result.provider} has no record for that ISBN. You can type the details in.`)
        return
      }
      if (result.found && !duplicate && Object.keys(foundValues(result)).length === 0) {
        toast.info(`${result.provider} has this ISBN but no details for it. You can type them in.`)
        return
      }
      setLookup(result)
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors?.isbn) setErrors((e) => ({ ...e, isbn: err.fieldErrors!.isbn }))
      else toast.error(errorMessage(err))
    } finally {
      setLooking(false)
    }
  }

  const applyDetails = (values: Partial<Record<MetadataField, string>>) => {
    setForm((f) => ({ ...f, ...values }))
    setLookup(null)
    const n = Object.keys(values).length
    toast.success(`Filled in ${n} ${n === 1 ? 'detail' : 'details'}. Check them, then save.`)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const errs: Record<string, string> = {}
    if (!form.title.trim()) errs.title = 'Title is required'
    if (!form.authors.trim()) errs.authors = 'At least one author is required'
    const year = toNumber(form.publishedYear)
    if (form.publishedYear && (year === null || year < 0 || year > new Date().getFullYear() + 1)) errs.publishedYear = 'Enter a valid year'
    setErrors(errs)
    if (Object.keys(errs).length) return

    const body: BookRequest = {
      isbn: form.isbn.trim() || null,
      title: form.title.trim(),
      subtitle: form.subtitle.trim() || null,
      authors: form.authors.trim(),
      publisher: form.publisher.trim() || null,
      publishedYear: year,
      genre: form.genre || null,
      language: form.language || null,
      pages: toNumber(form.pages),
      description: form.description.trim() || null,
      coverUrl: form.coverUrl.trim() || null,
      readUrl: form.readUrl.trim() || null,
      price: toNumber(form.price),
      buyUrl: form.buyUrl.trim() || null,
      tags: form.tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    }
    if (!editing) {
      body.copies = Math.max(0, Math.min(50, toNumber(form.copies) ?? 1))
      body.shelfLocation = form.shelfLocation.trim() || null
    }

    setSaving(true)
    try {
      const saved = editing ? await booksApi.update(bookId, body) : await booksApi.create(body)
      void qc.invalidateQueries({ queryKey: ['books'] })
      qc.setQueryData(['book', saved.id], saved)
      toast.success(editing ? 'Book updated' : 'Book added to the catalogue')
      navigate(`/books/${saved.id}`)
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) setErrors(err.fieldErrors)
      toast.error(err)
    } finally {
      setSaving(false)
    }
  }

  if (editing && existing.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-96 w-full" />
      </div>
    )
  }

  return (
    <>
      <Link
        to={editing ? `/books/${bookId}` : '/catalogue'}
        className="mb-5 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
      >
        <ArrowLeft className="size-4" /> {editing ? 'Back to book' : 'Back to catalogue'}
      </Link>
      <PageHeader
        title={editing ? 'Edit book' : 'Add a book'}
        description={editing ? existing.data?.title : 'Type an ISBN and fetch details to save time.'}
      />

      <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
        <Card className="space-y-5 p-5 sm:p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <Field label="ISBN" error={errors.isbn} hint="10 or 13 digits">
              {(fid) => (
                <div className="flex gap-2">
                  <Input id={fid} value={form.isbn} onChange={set('isbn')} inputMode="numeric" placeholder="9780143127550" />
                  <ScanButton
                    label="Scan the book's barcode"
                    expect="isbn"
                    onScan={(code) => {
                      const isbn = code.replace(/[^0-9Xx]/g, '')
                      setForm((f) => ({ ...f, isbn }))
                      void fetchDetails(isbn)
                    }}
                  />
                </div>
              )}
            </Field>
            <Button variant="secondary" onClick={() => fetchDetails()} loading={looking} className="sm:mb-[22px]">
              <Sparkles className="size-4" /> Fetch details
            </Button>
          </div>

          <Field label="Title" error={errors.title}>
            {(fid) => <Input id={fid} value={form.title} onChange={set('title')} required />}
          </Field>
          <Field label="Subtitle" error={errors.subtitle}>
            {(fid) => <Input id={fid} value={form.subtitle} onChange={set('subtitle')} />}
          </Field>
          <Field label="Authors" hint="Separate several authors with commas" error={errors.authors}>
            {(fid) => <Input id={fid} value={form.authors} onChange={set('authors')} required />}
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Publisher" error={errors.publisher}>
              {(fid) => <Input id={fid} value={form.publisher} onChange={set('publisher')} />}
            </Field>
            <Field label="Published year" error={errors.publishedYear}>
              {(fid) => <Input id={fid} type="number" inputMode="numeric" value={form.publishedYear} onChange={set('publishedYear')} />}
            </Field>
            <Field label="Genre" error={errors.genre}>
              {(fid) => (
                <Select id={fid} value={form.genre} onChange={set('genre')}>
                  <option value="">Choose a genre</option>
                  {[...new Set([...GENRES, ...(form.genre ? [form.genre] : [])])].map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Language" error={errors.language}>
              {(fid) => (
                <Select id={fid} value={form.language} onChange={set('language')}>
                  <option value="">Not set</option>
                  {[...new Set([...LANGUAGES, ...(form.language ? [form.language] : [])])].map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Pages" error={errors.pages}>
              {(fid) => <Input id={fid} type="number" min={1} value={form.pages} onChange={set('pages')} />}
            </Field>
            <Field label="Tags" hint="Comma separated, e.g. classic, award-winner" error={errors.tags}>
              {(fid) => <Input id={fid} value={form.tags} onChange={set('tags')} />}
            </Field>
          </div>

          <Field label="Description" error={errors.description}>
            {(fid) => <Textarea id={fid} rows={5} value={form.description} onChange={set('description')} />}
          </Field>
          <Field label="Cover image URL" error={errors.coverUrl}>
            {(fid) => <Input id={fid} type="url" value={form.coverUrl} onChange={set('coverUrl')} placeholder="https://…" />}
          </Field>
          <Field label="Read online link" hint="Optional. A free edition members can open, such as one on Project Gutenberg" error={errors.readUrl}>
            {(fid) => <Input id={fid} type="url" value={form.readUrl} onChange={set('readUrl')} placeholder="https://www.gutenberg.org/ebooks/…" />}
          </Field>
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-500/20 dark:bg-amber-500/5">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">Paid book</p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Give a price to list this book in the Paid books section. Leave it empty for a free book.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
              <Field label="Price" error={errors.price}>
                {(fid) => (
                  <Input id={fid} type="number" min="0" step="0.01" inputMode="decimal" value={form.price} onChange={set('price')} placeholder="0.00" />
                )}
              </Field>
              <Field label="Where to buy" hint="Optional. A shop page that sells this book" error={errors.buyUrl}>
                {(fid) => <Input id={fid} type="url" value={form.buyUrl} onChange={set('buyUrl')} placeholder="https://…" disabled={!form.price.trim()} />}
              </Field>
            </div>
          </div>

          {!editing && (
            <div className="grid grid-cols-1 gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-2 dark:bg-slate-800/40">
              <Field label="Copies to add" hint="Each copy gets its own barcode">
                {(fid) => <Input id={fid} type="number" min={0} max={50} value={form.copies} onChange={set('copies')} />}
              </Field>
              <Field label="Shelf location">
                {(fid) => <Input id={fid} value={form.shelfLocation} onChange={set('shelfLocation')} placeholder="e.g. B2-04" />}
              </Field>
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-5 dark:border-slate-800">
            <Button variant="outline" onClick={() => navigate(-1)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              {editing ? 'Save changes' : 'Add book'}
            </Button>
          </div>
        </Card>

        <div className="lg:sticky lg:top-24 lg:self-start">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Preview</p>
          <div className="mx-auto w-44 lg:w-full">
            <BookCover key={form.coverUrl} title={form.title || 'Untitled'} authors={form.authors} coverUrl={form.coverUrl || null} size="lg" />
          </div>
        </div>
      </form>
      {lookup && (
        <IsbnPreview
          lookup={lookup}
          current={form}
          editingId={editing ? bookId : undefined}
          onApply={applyDetails}
          onClose={() => setLookup(null)}
        />
      )}
    </>
  )
}
