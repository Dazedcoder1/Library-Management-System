import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, BookMarked, Moon, Sparkles, Sun, Timer } from 'lucide-react'
import { useTheme } from '../hooks/theme'
import { LanguageMenu } from '../components/LanguageMenu'

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: ReactNode; children: ReactNode }) {
  const { resolved, setTheme } = useTheme()
  return (
    <div className="grid grid-cols-1 min-h-dvh lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -right-24 -top-24 size-96 rounded-full bg-white/10 blur-3xl" aria-hidden />
        <div className="absolute -bottom-32 -left-16 size-96 rounded-full bg-fuchsia-400/20 blur-3xl" aria-hidden />
        <Link to="/" className="relative flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-white/15 backdrop-blur">
            <BookOpen className="size-5" />
          </span>
          <span className="text-lg font-semibold">Shelfwise</span>
        </Link>
        <div className="relative max-w-md">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight">Your whole library, beautifully organised.</h2>
          <ul className="mt-8 space-y-4 text-sm text-indigo-50">
            <li className="flex gap-3">
              <Sparkles className="size-5 shrink-0" /> Search the catalogue instantly and see what's on the shelf right now.
            </li>
            <li className="flex gap-3">
              <BookMarked className="size-5 shrink-0" /> Reserve a book and get told the moment it's ready for pickup.
            </li>
            <li className="flex gap-3">
              <Timer className="size-5 shrink-0" /> Renew loans online and keep track of due dates and fines.
            </li>
          </ul>
        </div>
        <p className="relative text-xs text-indigo-100/80">© {new Date().getFullYear()} Shelfwise</p>
      </div>
      <div className="relative flex items-center justify-center bg-white px-6 py-12 dark:bg-slate-950">
        <div className="absolute right-4 top-4 flex items-center gap-1">
          <LanguageMenu />
          <button
            type="button"
            onClick={() => setTheme(resolved === 'dark' ? 'light' : 'dark')}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Toggle dark mode"
          >
            {resolved === 'dark' ? <Sun className="size-5" /> : <Moon className="size-5" />}
          </button>
        </div>
        <div className="w-full max-w-sm">
          <Link to="/catalogue" className="mb-8 flex items-center gap-2 lg:hidden">
            <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white">
              <BookOpen className="size-5" />
            </span>
            <span className="font-semibold text-slate-900 dark:text-white">Shelfwise</span>
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">{title}</h1>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
          <div className="mt-8">{children}</div>
        </div>
      </div>
    </div>
  )
}
