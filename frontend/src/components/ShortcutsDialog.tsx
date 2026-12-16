import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { visibleStaffNav, type NavAccess } from './staffNav'

export function Kbd({ children }: { children: string }) {
  return (
    <kbd className="inline-flex min-w-6 items-center justify-center rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
      {children}
    </kbd>
  )
}

/** Lists the staff keyboard shortcuts. Opens with "?". */
export function ShortcutsDialog({ open, onClose, access, isMac }: { open: boolean; onClose: () => void; access: NavAccess; isMac: boolean }) {
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  const jumps = visibleStaffNav(access).flatMap((g) => g.items.filter((i) => i.key))
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center p-4 pt-[12vh]">
      <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        className="animate-page-in relative w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <h2 id="shortcuts-title" className="text-base font-semibold text-slate-900 dark:text-white">
            Keyboard shortcuts
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:hover:bg-slate-800"
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>
        <dl className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto px-5 text-sm dark:divide-slate-800">
          <div className="flex items-center justify-between py-2.5">
            <dt className="text-slate-700 dark:text-slate-200">Search books and members</dt>
            <dd className="flex gap-1">
              <Kbd>{isMac ? '⌘' : 'Ctrl'}</Kbd>
              <Kbd>K</Kbd>
            </dd>
          </div>
          {jumps.map((i) => (
            <div key={i.to} className="flex items-center justify-between py-2.5">
              <dt className="text-slate-700 dark:text-slate-200">Go to {i.label}</dt>
              <dd className="flex items-center gap-1 text-xs text-slate-400">
                <Kbd>g</Kbd> then <Kbd>{i.key!}</Kbd>
              </dd>
            </div>
          ))}
          <div className="flex items-center justify-between py-2.5">
            <dt className="text-slate-700 dark:text-slate-200">Show this list</dt>
            <dd>
              <Kbd>?</Kbd>
            </dd>
          </div>
        </dl>
      </div>
    </div>
  )
}

/** True when a key press is meant for a text box rather than for a shortcut. */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)
}
