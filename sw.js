/* Shelfwise service worker: keeps the app and the books you open on this device, so they work without a connection.
 * The build fills in VERSION and SHELL (vite.config.ts). */
const VERSION = 'c6b91852fa37'
const SHELL = ["assets/AccountPage-Dg3vpl-6.js","assets/AddFineModal-BmRWIFhT.js","assets/AdminPage-q0d3qEYw.js","assets/BookDetailPage-Cjf0uKhP.js","assets/BookEditorPage-DF3LbBTy.js","assets/CirculationPage-CYxTO4qn.js","assets/ConfirmButton-CMkDWxrB.js","assets/DashboardPage-TUPyEsy4.js","assets/DiscoverPage-DCMibP4_.js","assets/FinesPage-DYDvPXOG.js","assets/FinesTable-zgS_SnnQ.js","assets/GoalCard-BiUJXHfw.js","assets/GoalsPage-CaBSzEAs.js","assets/HoldsPage-Ea18wT-b.js","assets/HoldsTable-DzhVrf0c.js","assets/LandingPage-B2jg5Ppe.js","assets/LibrarianPage-DCe6oMvd.js","assets/LoansTable-DD2ZkzHQ.js","assets/MemberDetailPage-DGmpj_Zm.js","assets/MembersPage-Bn2Wqw8e.js","assets/NotificationsPage-B_t33q49.js","assets/PaidBooksPage-B_XNoxvP.js","assets/ReaderPage-DW-ynOY1.css","assets/ReaderPage-DzON0_0F.js","assets/Reveal-Db0LQg5e.js","assets/SettingsPage-C8H78Pm3.js","assets/SetupPage-lIRF7L_Y.js","assets/ShelfPage-Dwq5NJos.js","assets/StatCard-Dyx_N3Fw.js","assets/StatusBadge-0bXCXH7H.js","assets/arrow-left-Jfxuv2aY.js","assets/arrow-up-from-line-B2r6TbuY.js","assets/book-open-check-PRMxWhLq.js","assets/book-open-text-C7a-gmKV.js","assets/calendar-days-SPZj_vg-.js","assets/copy-BgsevIi9.js","assets/dict-B158n_TE.js","assets/heart-C9sBFzRb.js","assets/highlighter--9xc8ByX.js","assets/index-Bc96qLWi.css","assets/index-rtKZjyge.js","assets/key-round-CEWPfR_j.js","assets/message-square-text-BDcNzkVT.js","assets/pencil-DouozTza.js","assets/refresh-ccw-B8vDi9wb.js","assets/server-BaensrbA.js","assets/trash-DWj_adF6.js","assets/triangle-exclamation-point-DCV8KI1X.js","manifest.webmanifest","favicon.svg","icon-192.png"]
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
