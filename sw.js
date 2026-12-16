/* Shelfwise service worker: keeps the app and the books you open on this device, so they work without a connection.
 * The build fills in VERSION and SHELL (vite.config.ts). */
const VERSION = '55ac3bc63f39'
const SHELL = ["assets/AccountPage-ion2_Org.js","assets/AddFineModal-wQuoiUyj.js","assets/AdminPage-YEjkfMyA.js","assets/BookDetailPage-CYnPWxI3.js","assets/BookEditorPage-Ck5Yju75.js","assets/CirculationPage-yDDHTsop.js","assets/ConfirmButton-BWG5ltxx.js","assets/DashboardPage-DIjJIJ8Q.js","assets/DiscoverPage-DkAjn-TR.js","assets/FinesPage-Csfgfxxi.js","assets/FinesTable-DUstj3cz.js","assets/GoalCard-DwSuWBkH.js","assets/GoalsPage-BNCGjn8Y.js","assets/HoldsPage-Can5ASx6.js","assets/HoldsTable-BL2wyS6O.js","assets/LandingPage-BK7MoJ_B.js","assets/LibrarianPage-Br3kH9Tb.js","assets/LoansTable-BBbZtCKX.js","assets/MemberDetailPage-CqLnxlVd.js","assets/MembersPage-SsfzoTpl.js","assets/NotificationsPage-yv2Fm2_s.js","assets/PaidBooksPage-BLieUmEg.js","assets/ReaderPage-BL9_F0gw.js","assets/ReaderPage-DW-ynOY1.css","assets/Reveal-DvyHg6_j.js","assets/SettingsPage-BTBHQNOM.js","assets/SetupPage-DN5B_fdP.js","assets/ShelfPage-B8yc2jLI.js","assets/StatCard-BgTpRr8T.js","assets/StatusBadge-CtDtMde6.js","assets/arrow-left-CL4Iu5vs.js","assets/book-open-check-Dj72DLLG.js","assets/book-open-text-DakGp3RE.js","assets/calendar-days-_RRwHFu-.js","assets/copy-CIljNI7Q.js","assets/dict-B158n_TE.js","assets/heart-DlIlXo6m.js","assets/highlighter-BhTY1zzn.js","assets/index-Er4TK_qd.css","assets/index-kB0ePb3p.js","assets/key-round-C4hJUMpR.js","assets/message-square-text-CCTPJsex.js","assets/pencil-BO9qwK47.js","assets/refresh-ccw-YVxtzVRY.js","assets/server-B1h1AhkB.js","assets/trash-DNvYMR6U.js","assets/triangle-exclamation-point-9_j_ydct.js","manifest.webmanifest","favicon.svg","icon-192.png"]
const APP = `shelfwise-app-${VERSION}`
const BOOKS = 'shelfwise-books'
const MEDIA = 'shelfwise-media'
const BASE = new URL('./', self.location).pathname
const MEDIA_LIMIT = 400

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP)
      .then((cache) => cache.addAll([BASE + 'index.html', ...SHELL.map((f) => BASE + f)]))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('shelfwise-app-') && k !== APP).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

/** A book's text, its pictures list and the list of books the demo can open: kept for good once fetched. */
function isBook(url) {
  if (url.origin === self.location.origin && url.pathname.startsWith(BASE + 'texts/')) return true
  return /\/api\/books\/\d+\/text$/.test(url.pathname)
}

/** A book's details, fetched fresh when online and from the device when not. */
function isBookDetail(url) {
  return /\/api\/books\/\d+$/.test(url.pathname)
}

async function trim(cache, limit) {
  const keys = await cache.keys()
  for (let i = 0; i < keys.length - limit; i++) await cache.delete(keys[i])
}

async function networkFirst(request, cacheName, fallback) {
  const cache = await caches.open(cacheName)
  try {
    const res = await fetch(request)
    if (res.ok) cache.put(fallback ?? request, res.clone())
    return res
  } catch (err) {
    const hit = await cache.match(fallback ?? request)
    if (hit) return hit
    throw err
  }
}

async function cacheFirst(request, cacheName, limit) {
  const cache = await caches.open(cacheName)
  const hit = await cache.match(request)
  if (hit) return hit
  const res = await fetch(request)
  if (res.ok || res.type === 'opaque') {
    await cache.put(request, res.clone())
    if (limit) void trim(cache, limit)
  }
  return res
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)

  // Pages: always try the network for the newest site, and open the saved copy when offline.
  if (request.mode === 'navigate' && url.origin === self.location.origin) {
    event.respondWith(networkFirst(request, APP, BASE + 'index.html'))
    return
  }
  if (url.origin === self.location.origin && url.pathname.startsWith(BASE + 'assets/')) {
    event.respondWith(cacheFirst(request, APP))
    return
  }
  if (isBook(url)) {
    event.respondWith(networkFirst(request, BOOKS))
    return
  }
  if (isBookDetail(url)) {
    event.respondWith(networkFirst(request, BOOKS))
    return
  }
  // Covers and illustrations, including ones fetched ahead by "Save for offline".
  if (request.destination === 'image' || /\.(png|jpe?g|gif|webp|svg)$/i.test(url.pathname)) {
    event.respondWith(cacheFirst(request, MEDIA, MEDIA_LIMIT).catch(() => Response.error()))
  }
})
