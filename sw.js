/* Shelfwise service worker: keeps the app and the books you open on this device, so they work without a connection.
 * The build fills in VERSION and SHELL (vite.config.ts). */
const VERSION = '0d8309279f20'
const SHELL = ["assets/AccountPage-T2-F14sq.js","assets/AddFineModal-BPh68QAS.js","assets/AdminPage-CxzfjPyQ.js","assets/BookDetailPage-Cmqgzy4N.js","assets/BookEditorPage-Do7F_4jU.js","assets/CirculationPage-bSdxWGLz.js","assets/ConfirmButton-Dh85FkZz.js","assets/DashboardPage-jCM6WHbM.js","assets/DiscoverPage-MjjbWwp2.js","assets/FinesPage-tOd3ognx.js","assets/FinesTable-DFPCpTE7.js","assets/GoalCard-DdprXiYc.js","assets/GoalsPage-jWlzHmFy.js","assets/HoldsPage-goyshYXs.js","assets/HoldsTable-DVJCEFwQ.js","assets/LandingPage-eqsnUxJ5.js","assets/LibrarianPage-Bv114_LC.js","assets/LoansTable-sScbu5sT.js","assets/MemberDetailPage-CWQUUsmv.js","assets/MembersPage-BAyQSpQl.js","assets/NotificationsPage-CxpDWajK.js","assets/PaidBooksPage-BqAQaFAl.js","assets/ReaderPage-C15cH7wi.js","assets/ReaderPage-DW-ynOY1.css","assets/Reveal-C4fxljoP.js","assets/SettingsPage-iVpq5v6f.js","assets/SetupPage-Bnui6v_c.js","assets/ShelfPage-BHMl1u_Z.js","assets/StatCard-DNKoG6CY.js","assets/StatusBadge-DuxdauDs.js","assets/arrow-left-B2UNqkuI.js","assets/book-open-check-Bn7l4UNc.js","assets/book-open-text-CY0fQf9r.js","assets/calendar-days-B3L5NxMF.js","assets/copy-BlWCTmEx.js","assets/dict-B158n_TE.js","assets/heart-xhFXafCe.js","assets/highlighter-Bk-t4LB8.js","assets/index-4rm8ZXFf.js","assets/index-CIsOXfG4.css","assets/key-round-Dj8DROrj.js","assets/message-square-text-Dn8jeWp3.js","assets/pencil-CZ7k5QiX.js","assets/refresh-ccw-BguBaQ8C.js","assets/server-B1h1AhkB.js","assets/trash-DWR5ib0t.js","assets/triangle-exclamation-point-B7RsSr5x.js","manifest.webmanifest","favicon.svg","icon-192.png"]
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
