import { gradientFor } from '../lib/hash'
import { initials } from '../lib/format'
import { cn } from '../lib/cn'

export function Avatar({ name, className }: { name: string; className?: string }) {
  const [a, b] = gradientFor(name)
  return (
    <span
      className={cn(
        'inline-flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white',
        className,
      )}
      style={{ backgroundImage: `linear-gradient(135deg, ${a}, ${b})` }}
      aria-hidden
    >
      {initials(name)}
    </span>
  )
}
