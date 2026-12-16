import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import type { BookSummary } from '../api/types'
import { usePrice } from '../hooks/settings'
import { cn } from '../lib/cn'
import { BookCover } from './BookCover'
import { StarRating } from './StarRating'

/** A small label for the corner of a cover: the price of a paid book, or "Free" for one that reads online. */
export function PriceBadge({ book, className }: { book: Pick<BookSummary, 'price' | 'freeOnline'>; className?: string }) {
  const price = usePrice()
  if (book.price != null) {
    return (
      <span className={cn('rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-semibold text-amber-950 shadow-sm', className)}>
        {price(book.price)}
      </span>
    )
  }
  if (book.freeOnline) {
    return (
      <span className={cn('rounded-full bg-emerald-500 px-2 py-0.5 text-[11px] font-semibold text-white shadow-sm', className)}>Free</span>
    )
  }
  return null
}

/** A book in a grid or on a shelf: the cover with its price or "Free", then the title and author. */
export function BookTile({
  book,
  className,
  style,
  rating = false,
}: {
  book: BookSummary
  className?: string
  style?: CSSProperties
  rating?: boolean
}) {
  return (
    <Link
      to={`/books/${book.id}`}
      style={style}
      className={cn(
        'tile-in group flex flex-col rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
        className,
      )}
    >
      <div className="book-3d">
        <div className="book-3d-inner">
          <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
          <PriceBadge book={book} className="absolute right-1.5 top-1.5 z-[2]" />
        </div>
      </div>
      <p translate="no" className="mt-2.5 line-clamp-2 text-sm font-semibold leading-snug text-slate-900 transition-colors group-hover:text-indigo-600 dark:text-slate-100 dark:group-hover:text-indigo-300">
        {book.title}
      </p>
      <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{book.authors}</p>
      {rating && book.ratingCount > 0 && (
        <div className="mt-1.5">
          <StarRating value={book.averageRating} />
        </div>
      )}
    </Link>
  )
}
