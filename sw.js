/* Shelfwise service worker: keeps the app and the books you open on this device, so they work without a connection.
 * The build fills in VERSION and SHELL (vite.config.ts). */
const VERSION = 'e7abe94660a6'
const SHELL = ["assets/AccountPage-D5ehCx1q.js","assets/AddFineModal-DzuGaMAL.js","assets/AdminPage-BPxorc4P.js","assets/BookDetailPage-CTGnWuiK.js","assets/BookEditorPage-CsNleAYP.js","assets/CirculationPage-CCJ1_6fH.js","assets/ConfirmButton-Do5WXqwW.js","assets/DashboardPage-D5VfAZ8A.js","assets/DiscoverPage-Cz9b1sI_.js","assets/FinesPage-CXAMhL2S.js","assets/FinesTable-CP6QWNNG.js","assets/GoalCard-CRKVDm-D.js","assets/GoalsPage-CWdgsIbW.js","assets/HoldsPage-CNPq9qEE.js","assets/HoldsTable-C1VbRwbJ.js","assets/LandingPage-DwhGobCb.js","assets/LibrarianPage-C0QNhECo.js","assets/LoansTable-Dqr8kZpy.js","assets/MemberDetailPage-DRY-lJ1I.js","assets/MembersPage-DA_KMpN6.js","assets/NotificationsPage-C24hIc_U.js","assets/PaidBooksPage-dZaUsqA9.js","assets/ReaderPage-C8ot0NWY.js","assets/ReaderPage-DdxTaMo2.css","assets/RenewDialog-C020emvj.js","assets/Reveal-DZ-IU62r.js","assets/SettingsPage-ZsqnFveI.js","assets/SetupPage-c9qySsMM.js","assets/ShelfPage-DXY3S1wj.js","assets/StatCard-BGuExjvh.js","assets/StatusBadge-Dq7XbE3i.js","assets/arrow-left-D1-uLdnI.js","assets/book-open-check-CG2hK5W7.js","assets/book-open-text-B70fAuYG.js","assets/calendar-days-7Tlw3YxV.js","assets/copy-CuXmfSJJ.js","assets/dateRange-Cxyjaavs.js","assets/dict-B158n_TE.js","assets/heart-ZuIuONNd.js","assets/highlighter-CUoQAcPk.js","assets/index-BYhGVfe7.js","assets/index-C5rhB4Kw.css","assets/key-round-YauvfQRZ.js","assets/message-square-text-H2PuMKls.js","assets/pencil-DnPwEHaM.js","assets/server-CNhIbLv6.js","assets/trash-COFrX-bA.js","assets/triangle-exclamation-point-CiBX5G-G.js","manifest.webmanifest","favicon.svg","icon-192.png"]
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
