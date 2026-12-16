import { useEffect, useRef, useState, type ReactNode } from 'react'

const NUMBER = /^(\D*?)(\d{1,3}(?:,\d{3})+|\d+)(\D*)$/

function reducedMotion(): boolean {
  return typeof window === 'undefined' || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/**
 * Counts a figure up from zero the first time it shows, such as "1,234" or "12 free".
 * Anything that isn't a plain number is shown as it is.
 */
export function CountUp({ value, duration = 900 }: { value: ReactNode; duration?: number }) {
  const text = typeof value === 'number' ? value.toLocaleString() : typeof value === 'string' ? value : null
  const match = text ? NUMBER.exec(text) : null
  const target = match ? Number(match[2].replace(/,/g, '')) : 0
  const animate = !!match && target > 0 && import.meta.env.MODE !== 'test' && !reducedMotion()
  const [shown, setShown] = useState(animate ? 0 : target)
  const done = useRef(!animate)

  useEffect(() => {
    if (done.current) {
      setShown(target)
      return
    }
    let frame = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      setShown(Math.round(target * eased))
      if (t < 1) frame = requestAnimationFrame(tick)
      else done.current = true
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, duration])

  if (!match) return <>{value}</>
  const grouped = match[2].includes(',') || target >= 1000
  return (
    <span className="tabular-nums">
      {match[1]}
      {grouped ? shown.toLocaleString('en-US') : shown}
      {match[3]}
    </span>
  )
}
