/* Shelfwise service worker: keeps the app and the books you open on this device, so they work without a connection.
 * The build fills in VERSION and SHELL (vite.config.ts). */
const VERSION = 'ed6f3fe69dd0'
const SHELL = ["assets/AccountPage-BkspGWh2.js","assets/AdminPage-BJ2h_grr.js","assets/BookDetailPage-DE9djGYa.js","assets/BookEditorPage-2CnQbDAo.js","assets/CirculationPage-CspHRTTX.js","assets/ConfirmButton-CAjFMghu.js","assets/CopiesPage-CBVyOGfS.js","assets/DashboardPage-CTxgIrQW.js","assets/DiscoverPage-C6LZtaTG.js","assets/FinesPage-ByAMdCFN.js","assets/FinesTable-N5yBMkp9.js","assets/GoalCard-xezqricu.js","assets/GoalsPage-CV4POROG.js","assets/HoldsPage-D6VW9ial.js","assets/HoldsTable-C6Ct36OR.js","assets/LandingPage-CUIMN49K.js","assets/LibrarianPage-BDCGcilM.js","assets/LoanDetailModal-KchRhfcd.js","assets/LoansTable-CbEvr0ft.js","assets/MemberDetailPage-Dy8k6kjM.js","assets/MembersPage-DqCGZ-5M.js","assets/NotificationsPage-Yl1QTobS.js","assets/PaidBooksPage-BqeKDnVj.js","assets/PaymentsTable-BlrTx5is.js","assets/ReaderPage-BW5mMO0z.js","assets/ReaderPage-DdxTaMo2.css","assets/Receipt-BzmQ9t3T.js","assets/RenewDialog-Dm2exLC1.js","assets/ReportsPage-DOOhKeCN.js","assets/Reveal-vxKC8iJZ.js","assets/SettingsPage-DwdAXIEc.js","assets/SetupPage-DQH8EyG9.js","assets/ShelfPage-sL462rXu.js","assets/StaffSettingsPage-qjIlmTDw.js","assets/StatCard-CLCEMaUh.js","assets/StatusBadge-R2c-6m9P.js","assets/arrow-left-DoTy4dlG.js","assets/arrow-up-from-line-CSM3Qr8d.js","assets/book-check-DMQvRcgZ.js","assets/book-open-check-DIFSapb-.js","assets/book-open-text-BXzCOlKs.js","assets/calendar-days-Rh9LBQKR.js","assets/copy-DEftAYow.js","assets/dateRange-DcZvuQdi.js","assets/dict-B158n_TE.js","assets/heart-VTd69j4R.js","assets/highlighter-rMsJIgfD.js","assets/index-DGd4C85g.css","assets/index-DOVppiVL.js","assets/key-round-DRUBfZT9.js","assets/message-square-text-B8YmcX8j.js","assets/pencil-D0UUyjyv.js","assets/rotate-ccw-clock-79ABF0-m.js","assets/server-BgAwd82y.js","assets/trash-CKJadoyb.js","manifest.webmanifest","favicon.svg","icon-192.png"]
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
