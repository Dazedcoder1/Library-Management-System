/** Small stable string hash (djb2), used to pick fallback cover and avatar colours. */
export function hashString(value: string): number {
  let h = 5381
  for (let i = 0; i < value.length; i++) h = ((h << 5) + h + value.charCodeAt(i)) | 0
  return Math.abs(h)
}

const GRADIENTS: [string, string][] = [
  ['#6366f1', '#8b5cf6'],
  ['#0ea5e9', '#6366f1'],
  ['#14b8a6', '#0ea5e9'],
  ['#f59e0b', '#ef4444'],
  ['#ec4899', '#8b5cf6'],
  ['#10b981', '#14b8a6'],
  ['#f97316', '#ec4899'],
  ['#64748b', '#334155'],
]

export function gradientFor(seed: string): [string, string] {
  return GRADIENTS[hashString(seed) % GRADIENTS.length]
}
