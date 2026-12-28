import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, BookOpen, CornerDownLeft, Search, User as UserIcon } from 'lucide-react'
import { booksApi, librarianApi, usersApi } from '../api/endpoints'
import { useAuth } from '../hooks/auth'
import { useDebounce } from '../hooks/useDebounce'
import { cn } from '../lib/cn'
import { BookCover } from './BookCover'
import { navItems } from './nav'
import { visibleStaffNav } from './staffNav'

interface Item {
  key: string
  group: string
  label: string
  sub?: string
  to: string
  icon: React.ReactNode
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const navigate = useNavigate()
  const { user, isStaff, isAdmin } = useAuth()
  const inputRef = useRef<HTMLInputElement>(null)
  const q = useDebounce(query.trim(), 200)

  useEffect(() => {
    if (open) {
      setQuery('')
      setActive(0)
      window.setTimeout(() => inputRef.current?.focus(), 0)
    }
  }, [open])

  const books = useQuery({
    queryKey: ['palette', 'books', q],
    queryFn: ({ signal }) => booksApi.list({ q, size: 5 }, signal),
    enabled: open && q.length > 1,
  })
  const members = useQuery({
    queryKey: ['palette', 'users', q],
    queryFn: ({ signal }) => usersApi.list({ q, size: 4 }, signal),
    enabled: open && isStaff && q.length > 1,
  })
  const librarian = useQuery({ queryKey: ['librarian'], queryFn: librarianApi.status, staleTime: 10 * 60_000, retry: false })

  const items = useMemo<Item[]>(() => {
    const out: Item[] = []
    const lower = q.toLowerCase()
    // Staff see their workspace's names (Circulation desk, Reservations); members see the reader's.
    const pages = isStaff
      ? visibleStaffNav({ isAdmin, librarianOn: !!librarian.data?.enabled }).flatMap((g) => g.items)
      : navItems.filter(
          (n) => !(n.librarian && !librarian.data?.enabled) && !n.staff && !(n.admin && !isAdmin) && !(n.auth && !user),
        )
    for (const n of pages) {
      if (!lower || n.label.toLowerCase().includes(lower)) {
        out.push({ key: `nav-${n.to}`, group: 'Go to', label: n.label, to: n.to, icon: <n.icon className="size-4" /> })
      }
    }
    for (const b of books.data?.content ?? []) {
      out.push({
        key: `book-${b.id}`,
        group: 'Books',
        label: b.title,
        sub: b.authors,
        to: `/books/${b.id}`,
        icon: (
          <span className="w-6">
            <BookCover title={b.title} coverUrl={b.coverUrl} size="sm" className="rounded-sm" />
          </span>
        ),
      })
    }
    for (const m of members.data?.content ?? []) {
      out.push({
        key: `user-${m.id}`,
        group: 'Members',
        label: m.fullName,
        sub: `${m.cardNumber} · ${m.email}`,
        to: `/members/${m.id}`,
        icon: <UserIcon className="size-4" />,
      })
    }
    if (q) {
      out.push({
        key: 'search-all',
        group: 'Search',
        label: `Search the catalogue for “${q}”`,
        to: `/catalogue?q=${encodeURIComponent(q)}`,
        icon: <Search className="size-4" />,
      })
    }
    return out
  }, [q, books.data, members.data, isStaff, isAdmin, user, librarian.data])

  useEffect(() => setActive(0), [q])

  if (!open) return null

  const go = (item: Item | undefined) => {
    if (!item) return
    onClose()
    navigate(item.to)
  }

  let lastGroup = ''
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-start justify-center px-4 pt-[12vh]">
      <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center gap-3 border-b border-slate-100 px-4 dark:border-slate-800">
          <Search className="size-5 text-slate-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose()
              else if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActive((a) => Math.min(a + 1, items.length - 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActive((a) => Math.max(a - 1, 0))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                go(items[active])
              }
            }}
            placeholder={isStaff ? 'Search books, members or pages…' : 'Search books or pages…'}
            aria-label="Search"
            className="h-14 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-white"
          />
          <kbd className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-400 dark:border-slate-700">Esc</kbd>
        </div>
        <ul className="max-h-[60vh] overflow-y-auto p-2" role="listbox">
          {items.length === 0 && (
            <li className="px-3 py-8 text-center text-sm text-slate-500">No matches</li>
          )}
          {items.map((item, i) => {
            const header = item.group !== lastGroup
            lastGroup = item.group
            return (
              <li key={item.key}>
                {header && (
                  <p className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{item.group}</p>
                )}
                <button
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(item)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm',
                    i === active
                      ? 'bg-indigo-50 text-indigo-900 dark:bg-indigo-500/15 dark:text-white'
                      : 'text-slate-700 dark:text-slate-300',
                  )}
                >
                  <span className="flex size-6 items-center justify-center text-slate-500">{item.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{item.label}</span>
                    {item.sub && <span className="block truncate text-xs text-slate-500">{item.sub}</span>}
                  </span>
                  {i === active ? <CornerDownLeft className="size-4 text-slate-400" /> : <ArrowRight className="size-4 text-transparent" />}
                </button>
              </li>
            )
          })}
        </ul>
        <div className="flex items-center gap-2 border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400 dark:border-slate-800">
          <BookOpen className="size-3.5" /> Tip: press Ctrl K (⌘K on Mac) anywhere to open this.
        </div>
      </div>
    </div>,
    document.body,
  )
}
