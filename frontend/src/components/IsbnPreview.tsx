import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { TriangleAlert } from 'lucide-react'
import type { IsbnLookup } from '../api/types'
import { BookCover } from './BookCover'
import { Modal } from './Modal'
import { Button } from './ui'

/** The book editor fields a lookup can fill. */
export type MetadataField = 'title' | 'subtitle' | 'authors' | 'publisher' | 'publishedYear' | 'language' | 'pages' | 'description' | 'coverUrl' | 'tags'

const LABELS: Record<MetadataField, string> = {
  title: 'Title',
  subtitle: 'Subtitle',
  authors: 'Authors',
  publisher: 'Publisher',
  publishedYear: 'Published year',
  language: 'Language',
  pages: 'Pages',
  description: 'Description',
  coverUrl: 'Cover image',
  tags: 'Tags',
}

/** What the lookup found, as the text each editor field would hold. */
export function foundValues(lookup: IsbnLookup): Partial<Record<MetadataField, string>> {
  const m = lookup.metadata
  if (!m) return {}
  const values: Partial<Record<MetadataField, string>> = {
    title: m.title ?? '',
    subtitle: m.subtitle ?? '',
    authors: m.authors ?? '',
    publisher: m.publisher ?? '',
    publishedYear: m.publishedYear != null ? String(m.publishedYear) : '',
    language: m.language ?? '',
    pages: m.pages != null ? String(m.pages) : '',
    description: m.description ?? '',
    coverUrl: m.coverUrl ?? '',
    tags: m.subjects.slice(0, 5).join(', '),
  }
  for (const k of Object.keys(values) as MetadataField[]) if (!values[k]?.trim()) delete values[k]
  return values
}

interface Props {
  lookup: IsbnLookup
  /** What the editor holds now. A field that already has a different value is only replaced when it's ticked. */
  current: Record<MetadataField, string>
  /** The book being edited, so its own ISBN doesn't count as a duplicate. */
  editingId?: number
  onApply: (values: Partial<Record<MetadataField, string>>) => void
  onClose: () => void
}

/**
 * Shows what the metadata provider found for an ISBN next to what the form holds, so the librarian picks what to use.
 * Empty fields are ticked; a field with something different in it is left alone unless it's ticked. Nothing is saved here.
 */
export function IsbnPreview({ lookup, current, editingId, onApply, onClose }: Props) {
  const found = useMemo(() => foundValues(lookup), [lookup])
  const fields = Object.keys(found) as MetadataField[]
  const differs = (k: MetadataField) => found[k]!.trim() !== current[k].trim()
  const [picked, setPicked] = useState<Set<MetadataField>>(() => new Set(fields.filter((k) => differs(k) && !current[k].trim())))
  const duplicate = lookup.existing && lookup.existing.id !== editingId ? lookup.existing : null
  const count = [...picked].filter(differs).length

  const toggle = (k: MetadataField) =>
    setPicked((p) => {
      const next = new Set(p)
      if (next.has(k)) next.delete(k)
      else next.add(k)
      return next
    })

  const apply = () => {
    const values: Partial<Record<MetadataField, string>> = {}
    for (const k of picked) if (differs(k)) values[k] = found[k]
    onApply(values)
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Details for ISBN ${lookup.isbn}`}
      description={lookup.found ? `From ${lookup.provider}. Tick what to use; you can still correct it before saving.` : undefined}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {lookup.found ? 'Cancel' : 'Close'}
          </Button>
          {lookup.found && (
            <Button onClick={apply} disabled={count === 0 || !!duplicate}>
              {count === 0 ? 'Nothing to use' : `Use ${count} ${count === 1 ? 'detail' : 'details'}`}
            </Button>
          )}
        </>
      }
    >
      {duplicate && (
        <div role="alert" className="mb-4 flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-500/30 dark:bg-amber-500/10">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
          <div>
            <p className="font-medium text-slate-900 dark:text-white">
              This ISBN is already in the catalogue as {duplicate.title} by {duplicate.authors}.
            </p>
            <p className="mt-0.5 text-slate-600 dark:text-slate-300">
              Add more copies to that book instead of a second record.{' '}
              <Link to={`/books/${duplicate.id}`} className="font-medium text-indigo-700 underline dark:text-indigo-300">
                Open that book
              </Link>
            </p>
          </div>
        </div>
      )}
      {!lookup.found ? (
        <p className="text-sm text-slate-600 dark:text-slate-300">{lookup.provider} has no record for this ISBN.</p>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-[7rem_minmax(0,1fr)]">
          <div className="mx-auto w-28 sm:mx-0">
            <BookCover title={found.title ?? 'Untitled'} authors={found.authors ?? ''} coverUrl={found.coverUrl ?? null} size="md" />
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800" aria-label="Details found">
            {fields.map((k) => {
              const same = !differs(k)
              const id = `isbn-field-${k}`
              return (
                <li key={k} className="flex gap-3 py-2.5">
                  <input
                    id={id}
                    type="checkbox"
                    className="mt-1 size-4 shrink-0 accent-indigo-600"
                    checked={same || picked.has(k)}
                    disabled={same || !!duplicate}
                    onChange={() => toggle(k)}
                  />
                  <label htmlFor={id} className="min-w-0 flex-1 text-sm">
                    <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">{LABELS[k]}</span>
                    <span
                      className={k === 'description' ? 'line-clamp-4 text-slate-800 dark:text-slate-100' : 'break-words text-slate-800 dark:text-slate-100'}
                    >
                      {k === 'coverUrl' ? 'Cover from ' + lookup.provider : found[k]}
                    </span>
                    {same ? (
                      <span className="block text-xs text-slate-500">Already the same in the form</span>
                    ) : current[k].trim() ? (
                      <span className="block text-xs text-amber-700 dark:text-amber-300">
                        Replaces what the form has now:{' '}
                        {k === 'coverUrl' ? 'another cover' : current[k].length > 80 ? current[k].slice(0, 80) + '…' : current[k]}
                      </span>
                    ) : null}
                  </label>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </Modal>
  )
}
