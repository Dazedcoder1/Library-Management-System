/** Lets cards with the "spotlight" class glow where the pointer is, by setting --mx and --my on them. */
export function installSpotlight(): () => void {
  if (typeof window === 'undefined' || !window.matchMedia?.('(hover: hover)').matches) return () => {}
  let frame = 0
  let last: PointerEvent | null = null
  const update = () => {
    frame = 0
    const e = last
    if (!e || !(e.target instanceof Element)) return
    const el = e.target.closest<HTMLElement>('.spotlight')
    if (!el) return
    const r = el.getBoundingClientRect()
    el.style.setProperty('--mx', `${e.clientX - r.left}px`)
    el.style.setProperty('--my', `${e.clientY - r.top}px`)
  }
  const onMove = (e: PointerEvent) => {
    last = e
    if (!frame) frame = requestAnimationFrame(update)
  }
  document.addEventListener('pointermove', onMove, { passive: true })
  return () => {
    document.removeEventListener('pointermove', onMove)
    if (frame) cancelAnimationFrame(frame)
  }
}
