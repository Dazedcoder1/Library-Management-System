import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from './ui'

interface PaginationProps {
  page: number
  totalPages: number
  totalElements?: number
  onChange: (page: number) => void
}

export function Pagination({ page, totalPages, totalElements, onChange }: PaginationProps) {
  if (totalPages <= 1) {
    return totalElements !== undefined ? (
      <p className="px-1 py-3 text-xs text-slate-500 dark:text-slate-400">{totalElements} {totalElements === 1 ? 'result' : 'results'}</p>
    ) : null
  }
  return (
    <nav className="flex items-center justify-between gap-3 px-1 py-3" aria-label="Pagination">
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Page {page + 1} of {totalPages}
        {totalElements !== undefined && ` · ${totalElements} ${totalElements === 1 ? 'result' : 'results'}`}
      </p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page <= 0} onClick={() => onChange(page - 1)}>
          <ChevronLeft className="size-4" /> Previous
        </Button>
        <Button variant="outline" size="sm" disabled={page >= totalPages - 1} onClick={() => onChange(page + 1)}>
          Next <ChevronRight className="size-4" />
        </Button>
      </div>
    </nav>
  )
}
