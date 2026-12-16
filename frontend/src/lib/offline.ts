import { useEffect, useState, useSyncExternalStore } from 'react'
import { readingApi } from '../api/endpoints'

const SAVED_KEY = 'shelfwise.offline'

/** Starts the service worker that keeps the site and opened books on this device (built site only). */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => {
      /* the site still works online */
    })
  })
}

export const offlineSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'caches' in window

function subscribeOnline(cb: () => void) {
  window.addEventListener('online', cb)
  window.addEventListener('offline', cb)
  return () => {
    window.removeEventListener('online', cb)
    window.removeEventListener('offline', cb)
  }
}

export function useOnline() {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true)
}

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

// Browsers offer installing once, early; keep the offer until a button asks for it.
let deferred: InstallPromptEvent | null = null
const listeners = new Set<() => void>()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as InstallPromptEvent
    listeners.forEach((l) => l())
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    listeners.forEach((l) => l())
  })
}

export const isStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true)

/** iPhone and iPad Safari never offer installing; people add the site from the Share menu instead. */
export const isIos = () => typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent)

export function useInstall() {
  const [, tick] = useState(0)
  useEffect(() => {
    const l = () => tick((n) => n + 1)
    listeners.add(l)
    return () => {
      listeners.delete(l)
    }
  }, [])
  const standalone = isStandalone()
  return {
    canPrompt: !!deferred && !standalone,
    iosHelp: !deferred && !standalone && isIos(),
    install: async () => {
      if (!deferred) return false
      const e = deferred
      deferred = null
      await e.prompt()
      const { outcome } = await e.userChoice
      listeners.forEach((l) => l())
      return outcome === 'accepted'
    },
  }
}

export function savedOffline(): number[] {
  try {
    return JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]') as number[]
  } catch {
    return []
  }
}

/** Downloads a book's text and pictures so it opens without a connection. Every book you open is kept as well. */
export async function saveForOffline(bookId: number) {
  const text = await readingApi.text(bookId)
  await Promise.all(
    (text.illustrations ?? []).map((p) => fetch(p.src, { mode: 'no-cors' }).catch(() => undefined)),
  )
  const ids = [...new Set([...savedOffline(), bookId])]
  localStorage.setItem(SAVED_KEY, JSON.stringify(ids))
}
