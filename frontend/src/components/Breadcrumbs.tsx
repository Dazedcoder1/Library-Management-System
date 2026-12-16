import { ChevronRight } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { sectionFor, subPageLabel, type NavAccess } from './staffNav'

/** "Workspace › Members › Member details" above a staff page, built from where the page sits in the sidebar. */
export function Breadcrumbs({ access }: { access: NavAccess }) {
  const { pathname } = useLocation()
  const found = sectionFor(pathname, access)
  if (!found) return null
  const sub = subPageLabel(pathname)
  const crumbs: { label: string; to?: string }[] = [
    { label: found.group.label },
    { label: found.item.label, to: sub ? found.item.to : undefined },
  ]
  if (sub) crumbs.push({ label: sub })
  return (
    <nav aria-label="Breadcrumb" className="mb-4">
      <ol className="flex flex-wrap items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1
          return (
            <li key={`${c.label}-${i}`} className="flex items-center gap-1">
              {i > 0 && <ChevronRight className="size-3.5 text-slate-400 dark:text-slate-600" aria-hidden />}
              {c.to ? (
                <Link
                  to={c.to}
                  className="rounded hover:text-slate-900 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:hover:text-white"
                >
                  {c.label}
                </Link>
              ) : (
                <span
                  aria-current={last ? 'page' : undefined}
                  className={last ? 'font-medium text-slate-700 dark:text-slate-200' : undefined}
                >
                  {c.label}
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
