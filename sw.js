/* Shelfwise service worker: keeps the app and the books you open on this device, so they work without a connection.
 * The build fills in VERSION and SHELL (vite.config.ts). */
const VERSION = 'b0cec576df34'
const SHELL = ["assets/AccountPage-BCIoLGEW.js","assets/AddFineModal-DcaHf6B1.js","assets/AdminPage-BxubLZzk.js","assets/BookDetailPage-B4lfyCCa.js","assets/BookEditorPage-BDE2dJBp.js","assets/CirculationPage-DgjdbNoc.js","assets/ConfirmButton-8N7Xzq5I.js","assets/DashboardPage-qKLuRXJE.js","assets/DiscoverPage-BsueqJVg.js","assets/FinesPage-C-wXrGhR.js","assets/FinesTable-skbAyxq5.js","assets/GoalCard-CfhuxGfi.js","assets/GoalsPage-PZjQyk1K.js","assets/HoldsPage-CErSH0Gb.js","assets/HoldsTable-DPfwc9VY.js","assets/LandingPage-CIjcvg58.js","assets/LibrarianPage-CyqctNZ-.js","assets/LoansTable-A3OIGEOH.js","assets/MemberDetailPage-9_dVt7Sq.js","assets/MembersPage-Bi1JzpKK.js","assets/NotificationsPage-CmQ6805U.js","assets/PaidBooksPage-Cs0yR79A.js","assets/ReaderPage-BsbFaz-i.js","assets/ReaderPage-DW-ynOY1.css","assets/Reveal-B7lAucym.js","assets/SettingsPage-Dh8UR48w.js","assets/SetupPage-D02xz98n.js","assets/ShelfPage-C3Y3I_R3.js","assets/StatCard-A_3It5FR.js","assets/StatusBadge-C5E_MRj2.js","assets/arrow-left-BAS1_G0_.js","assets/book-open-check-MO7RLwJP.js","assets/book-open-text-DZRy7Ixd.js","assets/calendar-days-BRjzsWe6.js","assets/copy-DPKI5j4s.js","assets/dict-B158n_TE.js","assets/heart-BnzXTlJt.js","assets/highlighter-C5rUUZDS.js","assets/index-CIsOXfG4.css","assets/index-Cz8eGZWs.js","assets/key-round-BwEMY1Ib.js","assets/message-square-text-MfNuO63h.js","assets/pencil-B7hE_6YD.js","assets/refresh-ccw-qOY7HQid.js","assets/server-B1h1AhkB.js","assets/trash-CAehMeBc.js","assets/triangle-exclamation-point-B1C7xMOa.js","manifest.webmanifest","favicon.svg","icon-192.png"]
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
