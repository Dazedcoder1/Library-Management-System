/** Small stable string hash (djb2), used to pick fallback cover and avatar colours. */
export function hashString(value: string): number {
  let h = 5381
  for (let i = 0; i < value.length; i++) h = ((h << 5) + h + value.charCodeAt(i)) | 0
  return Math.abs(h)
}

// Cloth-bound book colours that sit well with the ink, paper and crimson palette.
const GRADIENTS: [string, string][] = [
  ['#c0222a', '#6e1a20'], // crimson
  ['#8c3a66', '#4f243b'], // plum
  ['#3d6083', '#293a4a'], // ink blue
  ['#2e6a44', '#1d3a28'], // forest
  ['#cf8c21', '#8e5218'], // ochre
  ['#c9451a', '#842e19'], // ember
  ['#5b544a', '#24221f'], // charcoal
  ['#4f789d', '#334e6a'], // slate blue
]

export function gradientFor(seed: string): [string, string] {
  return GRADIENTS[hashString(seed) % GRADIENTS.length]
}
