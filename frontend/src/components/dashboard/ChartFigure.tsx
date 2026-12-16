import { useId, type ReactNode } from 'react'
import { Card, CardHeader, EmptyState, Skeleton } from '../ui'
import { cn } from '../../lib/cn'

export interface ChartTable {
  columns: string[]
  rows: (string | number)[][]
}

/**
 * One chart card. The drawing is hidden from screen readers; the same figures are given to them as a table,
 * with the card's title as its caption.
 */
export function ChartFigure({
  title,
  description,
  loading,
  empty,
  emptyText = 'Nothing in this range yet.',
  table,
  height = 'h-64',
  className,
  children,
}: {
  title: string
  description?: string
  loading: boolean
  empty: boolean
  emptyText?: string
  table: ChartTable
  height?: string
  className?: string
  children: ReactNode
}) {
  const id = useId()
  return (
    <Card className={className}>
      <figure aria-labelledby={id} className="m-0">
        <CardHeader title={<span id={id}>{title}</span>} description={description} />
        <div className={cn('px-2 py-4', height)}>
          {loading ? (
            <Skeleton className="mx-3 h-full" />
          ) : empty ? (
            <EmptyState title={emptyText} />
          ) : (
            <div aria-hidden="true" className="h-full">
              {children}
            </div>
          )}
        </div>
        {!loading && !empty && (
          <table className="sr-only">
            <caption>{title}</caption>
            <thead>
              <tr>
                {table.columns.map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((v, j) => (j === 0 ? <th key={j} scope="row">{v}</th> : <td key={j}>{v}</td>))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </figure>
    </Card>
  )
}
