/* Shelfwise service worker: keeps the app and the books you open on this device, so they work without a connection.
 * The build fills in VERSION and SHELL (vite.config.ts). */
const VERSION = '270d699b89c5'
const SHELL = ["assets/AccountPage-nHLjj7Qt.js","assets/AddFineModal-ygRWyrdG.js","assets/AdminPage-DXDg0nhV.js","assets/BookDetailPage-ySmBESme.js","assets/BookEditorPage-BubGoTj6.js","assets/CirculationPage-CrUWXdHC.js","assets/ConfirmButton-D5D56ghu.js","assets/DashboardPage-b-cagMuw.js","assets/DiscoverPage-BJOtwuia.js","assets/FinesPage-Cqt9G7Kl.js","assets/FinesTable-C-z_NQvq.js","assets/GoalCard-BLUtWWNc.js","assets/GoalsPage-tO_-LyCg.js","assets/HoldsPage-1Q1-VjZt.js","assets/HoldsTable-D1Jw_GGA.js","assets/LandingPage-BYcRdTni.js","assets/LibrarianPage-Cc_EVID2.js","assets/LoansTable-D2q7p3NZ.js","assets/MemberDetailPage-D3JOFbzz.js","assets/MembersPage-BJy8xyCZ.js","assets/NotificationsPage-CqM5nF9q.js","assets/PaidBooksPage-DDpNSD7c.js","assets/ReaderPage-CEYllmFQ.css","assets/ReaderPage-agtw4EK7.js","assets/Reveal-BvLLhUIw.js","assets/SettingsPage-CCDKR9nM.js","assets/SetupPage-D_H8Pyhn.js","assets/ShelfPage-mbHBU2pA.js","assets/StatCard-B3FLpN3S.js","assets/StatusBadge-BS2vJ0Ro.js","assets/arrow-left-BMY-LjJj.js","assets/book-open-check-D2jk9o5h.js","assets/book-open-text-BjGp2MB2.js","assets/calendar-days-DIhSEjDq.js","assets/copy-CyhVPcPT.js","assets/dict-B158n_TE.js","assets/heart-DSu7eRjE.js","assets/highlighter-CreaUpmr.js","assets/index-BL5JDTEx.js","assets/index-DDGBdpdf.css","assets/key-round-UFieO-Eo.js","assets/message-square-text-CBonSb9j.js","assets/pencil-yfvhW1lu.js","assets/refresh-ccw-BbdSfA3U.js","assets/server-ccmgp26Q.js","assets/trash--RmG0Abz.js","assets/triangle-exclamation-point-C4ypKj6s.js","manifest.webmanifest","favicon.svg","icon-192.png"]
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
