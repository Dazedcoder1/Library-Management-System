/* Shelfwise service worker: keeps the app and the books you open on this device, so they work without a connection.
 * The build fills in VERSION and SHELL (vite.config.ts). */
const VERSION = '98a1c354c6a8'
const SHELL = ["assets/AccountPage-DKv_adU4.js","assets/AddFineModal-Dzmuycaj.js","assets/AdminPage-Cv0V3Me4.js","assets/BookDetailPage-Cgy4zyNE.js","assets/BookEditorPage-DCP1yInS.js","assets/CirculationPage-l4CmOm-o.js","assets/ConfirmButton-D1eSzWcM.js","assets/DashboardPage-ByB-byQJ.js","assets/DiscoverPage-9XS0cLnn.js","assets/FinesPage-DZgqH0yn.js","assets/FinesTable-CvhX4p-S.js","assets/GoalCard-DMIy9fJW.js","assets/GoalsPage-C1gmeD6J.js","assets/HoldsPage-dQvwhUmO.js","assets/HoldsTable-BiNpWCQX.js","assets/LandingPage-B-eEECru.js","assets/LibrarianPage-bJpTeMEV.js","assets/LoansTable-BTj31LaA.js","assets/MemberDetailPage-GNwLAxK0.js","assets/MembersPage-CUHYsD9g.js","assets/NotificationsPage-DEuFqyiP.js","assets/PaidBooksPage-DNYRkNnC.js","assets/ReaderPage-Bp_K7Y2n.js","assets/ReaderPage-DW-ynOY1.css","assets/Reveal-D5WYm6dS.js","assets/SettingsPage-Bg2Vuw-f.js","assets/SetupPage-DJhJ12Wr.js","assets/ShelfPage-CFQCRrdG.js","assets/StatCard-BfGc984h.js","assets/StatusBadge-pzA8y9Xh.js","assets/arrow-left-CUUPFVUH.js","assets/book-open-check-DCQbEcpp.js","assets/book-open-text-BsVOY72r.js","assets/calendar-days-3TSNIUzj.js","assets/copy-DqUhWi97.js","assets/dict-B158n_TE.js","assets/heart-vdlyIrho.js","assets/highlighter-BYWKVzui.js","assets/index-Er4TK_qd.css","assets/index-VKbnBSvD.js","assets/key-round-BZDYpStH.js","assets/message-square-text-BSDsYXLw.js","assets/pencil-CBC5gHMw.js","assets/refresh-ccw-C_evJK22.js","assets/server-B1h1AhkB.js","assets/trash-hmUnxAR4.js","assets/triangle-exclamation-point-qcWtldHS.js","manifest.webmanifest","favicon.svg","icon-192.png"]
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
