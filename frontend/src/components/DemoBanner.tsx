import { useState } from 'react'
import { DEMO } from '../api/client'

/** Shown only on the static demo site: says how the demo works and lets visitors start over. */
export function DemoBanner() {
  const [busy, setBusy] = useState(false)
  if (!DEMO) return null

  const reset = async () => {
    setBusy(true)
    const { resetDemo } = await import('../demo/server')
    resetDemo()
    localStorage.removeItem('shelfwise.token')
    window.location.assign(import.meta.env.BASE_URL)
  }

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-indigo-600 px-4 py-2 text-center text-xs text-white">
      <span>
        Live demo with sample data. Changes stay in this browser only, so please don't use a real password.
      </span>
      <button
        type="button"
        onClick={reset}
        disabled={busy}
        className="rounded-md bg-white/15 px-2 py-0.5 font-medium hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-60"
      >
        Reset demo data
      </button>
    </div>
  )
}
