import { useEffect, useRef, useState } from 'react'
import { Check, Languages } from 'lucide-react'
import { LANGUAGES, setLang, useLang } from '../i18n'
import { cn } from '../lib/cn'

/** Picks the site's language: English, Hindi or Bengali. */
export function LanguageMenu({ className, buttonClassName }: { className?: string; buttonClassName?: string }) {
  const lang = useLang()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className={cn('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Language"
        title="Language"
        className={
          buttonClassName ??
          'flex items-center gap-1 rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
        }
      >
        <Languages className="size-5" />
        <span className="text-xs font-semibold uppercase" translate="no">
          {lang === 'en' ? 'EN' : lang === 'hi' ? 'हि' : 'বা'}
        </span>
      </button>
      {open && (
        <div
          role="menu"
          translate="no"
          className="absolute right-0 z-50 mt-2 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-800 dark:bg-slate-900"
        >
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              type="button"
              role="menuitemradio"
              aria-checked={lang === l.code}
              lang={l.code}
              onClick={() => {
                setOpen(false)
                void setLang(l.code)
              }}
              className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <span className="flex-1">{l.name}</span>
              {l.code !== 'en' && <span className="text-xs text-slate-400">{l.english}</span>}
              {lang === l.code && <Check className="size-4 text-indigo-600 dark:text-indigo-400" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
