import { useState } from 'react'
import { gradientFor } from '../lib/hash'
import { cn } from '../lib/cn'
import { apiUrl } from '../api/client'

interface BookCoverProps {
  title: string
  authors?: string | null
  coverUrl?: string | null
  className?: string
  size?: 'sm' | 'md' | 'lg'
}

/** Book cover image with a generated gradient cover when there is no image or it fails to load. */
export function BookCover({ title, authors, coverUrl, className, size = 'md' }: BookCoverProps) {
  const [failed, setFailed] = useState(false)
  const showImage = !!coverUrl && !failed

  if (showImage) {
    return (
      <img
        src={apiUrl(coverUrl)}
        alt={`Cover of ${title}`}
        loading="lazy"
        onError={() => setFailed(true)}
        onLoad={(e) => {
          // Open Library answers missing covers with a 1x1 pixel image.
          if (e.currentTarget.naturalWidth <= 1) setFailed(true)
        }}
        className={cn('aspect-[2/3] w-full rounded-lg object-cover shadow-sm ring-1 ring-black/5 bg-slate-100 dark:bg-slate-800', className)}
      />
    )
  }

  const [from, to] = gradientFor(title)
  return (
    <div
      role="img"
      aria-label={`Cover of ${title}`}
      data-testid="generated-cover"
      className={cn(
        'relative flex aspect-[2/3] w-full flex-col justify-between overflow-hidden rounded-lg p-3 text-white shadow-sm ring-1 ring-black/5',
        className,
      )}
      style={{ backgroundImage: `linear-gradient(150deg, ${from}, ${to})` }}
    >
      <div className="absolute inset-y-0 left-0 w-1.5 bg-black/15" aria-hidden />
      <p
        className={cn(
          'line-clamp-4 font-semibold leading-tight drop-shadow-sm',
          size === 'sm' ? 'text-[9px]' : size === 'lg' ? 'text-lg' : 'text-sm',
        )}
      >
        {title}
      </p>
      {authors && size !== 'sm' && (
        <p className={cn('line-clamp-2 opacity-85', size === 'lg' ? 'text-sm' : 'text-[11px]')}>{authors}</p>
      )}
    </div>
  )
}
