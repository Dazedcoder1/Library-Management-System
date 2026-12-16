/* Shelfwise service worker: keeps the app and the books you open on this device, so they work without a connection.
 * The build fills in VERSION and SHELL (vite.config.ts). */
const VERSION = '9f99caf39956'
const SHELL = ["assets/AccountPage-BzJssqJV.js","assets/AddFineModal-Bev2IrqL.js","assets/AdminPage-ty4cFDtW.js","assets/BookDetailPage-DoD9320P.js","assets/BookEditorPage-BgTn7Fbr.js","assets/CirculationPage-DJwjEfsa.js","assets/ConfirmButton-DbZW-eBQ.js","assets/DashboardPage-tDRFQkGL.js","assets/DiscoverPage-DjWmzyuC.js","assets/FinesPage-OQTeIKYT.js","assets/FinesTable-DMkRJZ7w.js","assets/GoalCard-DMrqndzb.js","assets/GoalsPage-BlqOLtT6.js","assets/HoldsPage-CQtqCm2R.js","assets/HoldsTable-DY97Z6hu.js","assets/LandingPage-aMhO72Rq.js","assets/LibrarianPage-k8VYyW3x.js","assets/LoansTable-DggJEKSl.js","assets/MemberDetailPage-DqnDe8D9.js","assets/MembersPage-DZ2ZA8Z4.js","assets/NotificationsPage-CyMV8Gji.js","assets/PaidBooksPage-DWE8M1uo.js","assets/ReaderPage-CEYllmFQ.css","assets/ReaderPage-DBBfZgtX.js","assets/Reveal-ByfSgLTK.js","assets/SettingsPage-BR7pbcRs.js","assets/SetupPage-CzIz5XCV.js","assets/ShelfPage-BAiN8Aju.js","assets/StatCard-BEmP7dvh.js","assets/StatusBadge-aFq7hnJE.js","assets/arrow-left-jlaW4ufQ.js","assets/book-open-check-Cy2xkYec.js","assets/book-open-text-CpVDTVHg.js","assets/calendar-days-CCwcQWTJ.js","assets/copy-CuqpFvHB.js","assets/dict-B158n_TE.js","assets/heart-7nTlvAOq.js","assets/highlighter-DfI9tcgu.js","assets/index-BgHdpEGj.css","assets/index-IgYP4ALp.js","assets/key-round-g0Bd5_ge.js","assets/message-square-text-C0Sx1ctd.js","assets/pencil-BxJ_qGqQ.js","assets/refresh-ccw-81dQis3S.js","assets/server-ccmgp26Q.js","assets/trash-Ci0lPshU.js","assets/triangle-exclamation-point-B3TtwGX5.js","manifest.webmanifest","favicon.svg","icon-192.png"]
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
