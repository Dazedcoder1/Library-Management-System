import { useEffect, useRef, useState, type ElementType, type ReactNode } from 'react'
import { cn } from '../lib/cn'

/** Fades its content up into view the first time it scrolls onto the screen. */
export function Reveal({
  children,
  className,
  delay = 0,
  as: Tag = 'div',
  ...rest
}: {
  children: ReactNode
  className?: string
  delay?: number
  as?: ElementType
  'aria-label'?: string
}) {
  const ref = useRef<HTMLElement>(null)
  const [shown, setShown] = useState(() => typeof IntersectionObserver === 'undefined')

  useEffect(() => {
    if (shown || !ref.current) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown(true)
          io.disconnect()
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    )
    io.observe(ref.current)
    return () => io.disconnect()
  }, [shown])

  return (
    <Tag {...rest} ref={ref} data-shown={shown} className={cn('reveal', className)} style={{ transitionDelay: shown ? `${delay}ms` : undefined }}>
      {children}
    </Tag>
  )
}
