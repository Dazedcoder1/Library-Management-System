/* Shelfwise service worker: keeps the app and the books you open on this device, so they work without a connection.
 * The build fills in VERSION and SHELL (vite.config.ts). */
const VERSION = 'cfb1cb21e420'
const SHELL = ["assets/AccountPage-DJW901OT.js","assets/AddFineModal-2Y8F2Vhn.js","assets/AdminPage-bqAKArXA.js","assets/BookDetailPage-Ci3K2c6s.js","assets/BookEditorPage-DAoyUQz3.js","assets/CirculationPage--6Rh6hMr.js","assets/ConfirmButton-BJpfZk59.js","assets/DashboardPage-MVXfClIz.js","assets/DiscoverPage-BOBsSG0R.js","assets/FinesPage-Dyap-Yvm.js","assets/FinesTable-D9jkqHG1.js","assets/GoalCard-C7Ecuvjq.js","assets/GoalsPage-DYmcMXX7.js","assets/HoldsPage-Ld5IEg_N.js","assets/HoldsTable-DuTrG5r-.js","assets/LandingPage-CFKbHzDM.js","assets/LibrarianPage-DipaaP1U.js","assets/LoansTable-DynMgVOw.js","assets/MemberDetailPage-D-CBpXsM.js","assets/MembersPage-DsREZUl-.js","assets/NotificationsPage-3GcU7Znz.js","assets/PaidBooksPage-Cp3lU5tt.js","assets/ReaderPage-DOtR53aM.js","assets/ReaderPage-DW-ynOY1.css","assets/Reveal-D3I17mIk.js","assets/SettingsPage-BoREhQDG.js","assets/SetupPage-B1rx7F1z.js","assets/ShelfPage-D_a1hKaA.js","assets/StatCard-CpkpwpBd.js","assets/StatusBadge-ug3HMt85.js","assets/arrow-left-z68j5pIh.js","assets/book-open-check-ZGJ6lypW.js","assets/book-open-text-Cy9Vy1_d.js","assets/calendar-days-BHmOPBHr.js","assets/copy-D0GW5jtC.js","assets/dict-B158n_TE.js","assets/heart-6LrQj0Ca.js","assets/highlighter-CZfDC3ru.js","assets/index-1m85ng_E.css","assets/index-DeiPMzgw.js","assets/key-round-CV-7J4p2.js","assets/message-square-text-JrbTwpk6.js","assets/pencil-DZa4AIWB.js","assets/refresh-ccw-DoGlnTMS.js","assets/server-B1h1AhkB.js","assets/trash-BFR3ujrl.js","assets/triangle-exclamation-point-DPpgf7Y6.js","manifest.webmanifest","favicon.svg","icon-192.png"]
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
