import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Copy, ImageDown, StickyNote, Trash2, X } from 'lucide-react'
import type { Highlight, HighlightColor } from '../api/types'
import { COLORS } from '../lib/highlights'

/** The reader's colours, so these pieces match the page. */
export interface Ink {
  paper: string
  ink: string
  muted: string
  accent: string
  dark: boolean
}

const border = (t: Ink) => (t.dark ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.1)')

function Swatches({ value, onPick, size = 'size-7' }: { value?: HighlightColor; onPick: (c: HighlightColor) => void; size?: string }) {
  return (
    <div className="flex items-center gap-1.5">
      {COLORS.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={() => onPick(c.id)}
          aria-label={`Highlight in ${c.label.toLowerCase()}`}
          aria-pressed={value === c.id}
          className={`${size} rounded-full border-2 transition hover:scale-110`}
          style={{ background: c.swatch, borderColor: value === c.id ? 'currentColor' : 'transparent' }}
        />
      ))}
    </div>
  )
}

/** Shown over selected text: highlight it, add a note, make a quote picture or copy it. */
export function SelectionBar(props: {
  rect: DOMRect
  below: boolean
  theme: Ink
  signedIn: boolean
  onColor: (c: HighlightColor) => void
  onNote: () => void
  onPicture: () => void
  onCopy: () => void
}) {
  const { rect, below, theme: t } = props
  const width = props.signedIn ? 340 : 280
  const left = Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - 8)
  const top = below ? Math.min(window.innerHeight - 64, rect.bottom + 14) : Math.max(8, rect.top - 58)
  const btn = 'flex items-center gap-1 rounded-full px-2 py-1.5 text-xs font-medium transition hover:bg-black/5'
  return (
    <div
      role="toolbar"
      aria-label="Selected text"
      className="animate-page-in fixed z-40 flex items-center gap-1 rounded-full border px-2 py-1.5 font-sans shadow-xl"
      style={{ left, top, width, background: t.paper, color: t.ink, borderColor: border(t) }}
      onMouseDown={(e) => e.preventDefault()}
    >
      {props.signedIn ? (
        <>
          <Swatches onPick={props.onColor} size="size-6" />
          <button type="button" className={btn} onClick={props.onNote}>
            <StickyNote className="size-4" /> Note
          </button>
        </>
      ) : (
        <Link to="/login" className={btn} style={{ color: t.accent }}>
          Sign in to highlight
        </Link>
      )}
      <span className="flex-1" />
      <button type="button" className={btn} onClick={props.onPicture} aria-label="Make a quote picture" title="Quote picture">
        <ImageDown className="size-4" />
      </button>
      <button type="button" className={btn} onClick={props.onCopy} aria-label="Copy" title="Copy">
        <Copy className="size-4" />
      </button>
    </div>
  )
}

/** One highlight opened from the page: its note, colour, quote picture, or removing it. */
export function HighlightSheet(props: {
  highlight: Highlight
  theme: Ink
  font: string
  focusNote: boolean
  onClose: () => void
  onSave: (note: string) => void
  onColor: (c: HighlightColor) => void
  onPicture: () => void
  onDelete: () => void
}) {
  const { highlight: h, theme: t } = props
  const [note, setNote] = useState(h.note ?? '')
  useEffect(() => setNote(h.note ?? ''), [h.id, h.note])
  const changed = note.trim() !== (h.note ?? '')
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/30 font-sans sm:items-center" onClick={props.onClose}>
      <div
        role="dialog"
        aria-label="Highlight"
        onClick={(e) => e.stopPropagation()}
        className="animate-fade-up w-full max-w-md rounded-t-2xl border p-4 shadow-2xl sm:rounded-2xl"
        style={{ background: t.paper, color: t.ink, borderColor: border(t) }}
      >
        <div className="mb-3 flex items-center justify-between">
          <Swatches value={h.color} onPick={props.onColor} />
          <button type="button" onClick={props.onClose} className="rounded p-1" style={{ color: t.muted }} aria-label="Close">
            <X className="size-4" />
          </button>
        </div>
        <blockquote className="mb-3 max-h-40 overflow-y-auto border-l-4 pl-3 text-[15px] leading-relaxed" style={{ fontFamily: props.font, borderColor: COLORS.find((c) => c.id === h.color)?.swatch }}>
          {h.quote}
        </blockquote>
        <textarea
          value={note}
          autoFocus={props.focusNote}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Add a note"
          maxLength={5000}
          rows={3}
          aria-label="Note"
          className="w-full resize-y rounded-lg border bg-transparent px-3 py-2 text-sm outline-none focus:ring-2"
          style={{ borderColor: border(t) }}
        />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={props.onDelete} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm text-red-600 hover:bg-red-500/10">
            <Trash2 className="size-4" /> Remove
          </button>
          <button type="button" onClick={props.onPicture} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm hover:bg-black/5">
            <ImageDown className="size-4" /> Quote picture
          </button>
          <span className="flex-1" />
          <button
            type="button"
            disabled={!changed}
            onClick={() => props.onSave(note)}
            className="rounded-lg px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
            style={{ background: t.accent }}
          >
            Save note
          </button>
        </div>
      </div>
    </div>
  )
}

/** Every highlight in the book, in reading order. */
export function NotesList(props: { list: Highlight[]; theme: Ink; font: string; signedIn: boolean; onGo: (h: Highlight) => void; onOpen: (h: Highlight) => void; onCopyAll: () => void }) {
  const { theme: t } = props
  if (!props.signedIn) {
    return (
      <p className="p-4 text-sm" style={{ color: t.muted }}>
        <Link to="/login" style={{ color: t.accent }} className="font-semibold">
          Sign in
        </Link>{' '}
        to highlight lines and keep notes as you read.
      </p>
    )
  }
  if (!props.list.length) {
    return (
      <p className="p-4 text-sm" style={{ color: t.muted }}>
        Select any words on the page to highlight them or add a note. They'll be listed here.
      </p>
    )
  }
  return (
    <div className="flex min-h-0 flex-col">
      <ol className="min-h-0 flex-1 divide-y overflow-y-auto" style={{ borderColor: border(t) }}>
        {props.list.map((h) => (
          <li key={h.id} className="flex gap-3 px-4 py-3">
            <span className="mt-1 w-1 shrink-0 self-stretch rounded" style={{ background: COLORS.find((c) => c.id === h.color)?.swatch }} />
            <div className="min-w-0 flex-1">
              <button type="button" onClick={() => props.onGo(h)} className="line-clamp-3 text-left text-[15px] leading-snug" style={{ fontFamily: props.font }}>
                {h.quote}
              </button>
              {h.note && <p className="mt-1 whitespace-pre-line text-xs" style={{ color: t.muted }}>{h.note}</p>}
              <button type="button" onClick={() => props.onOpen(h)} className="mt-1 text-xs font-semibold" style={{ color: t.accent }}>
                {h.note ? 'Edit note' : 'Add note'}
              </button>
            </div>
          </li>
        ))}
      </ol>
      <button type="button" onClick={props.onCopyAll} className="flex items-center justify-center gap-1.5 border-t px-4 py-2.5 text-sm font-medium hover:bg-black/5" style={{ borderColor: border(t) }}>
        <Copy className="size-4" /> Copy all notes
      </button>
    </div>
  )
}
