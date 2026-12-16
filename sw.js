/* Shelfwise service worker: keeps the app and the books you open on this device, so they work without a connection.
 * The build fills in VERSION and SHELL (vite.config.ts). */
const VERSION = '1760bf22480e'
const SHELL = ["assets/AccountPage-BO23n3XR.js","assets/AddFineModal-DpAGO6uG.js","assets/AdminPage-Cussj3g9.js","assets/BookDetailPage-CzvIc3rw.js","assets/BookEditorPage-0uvVDRPy.js","assets/CirculationPage-BIeks8GK.js","assets/ConfirmButton-CS0Er6kc.js","assets/DashboardPage-tEQ1ScYb.js","assets/DiscoverPage-iTwVFQLP.js","assets/FinesPage-C0ID3PyF.js","assets/FinesTable-DzhBwKXI.js","assets/GoalCard-DA2bIrkA.js","assets/GoalsPage-DduHkPdk.js","assets/HoldsPage-Y10_5aGc.js","assets/HoldsTable-i2LC5oIp.js","assets/LandingPage-BrRtTYiY.js","assets/LibrarianPage-BfPA-KhM.js","assets/LoansTable-Blxht_Pp.js","assets/MemberDetailPage-DvgWuhEB.js","assets/MembersPage-BlW0Rg07.js","assets/NotificationsPage-B3S4312k.js","assets/PaidBooksPage-DGLZvwMT.js","assets/ReaderPage-Cpv36cRf.css","assets/ReaderPage-D9EY2fwt.js","assets/Reveal-CPEAZAAb.js","assets/SettingsPage-BneRQ9pa.js","assets/SetupPage-DPE0tzGh.js","assets/ShelfPage-BIU5GFCT.js","assets/StatCard-Be_4kL0C.js","assets/StatusBadge-rkiBuKFw.js","assets/arrow-left-CbdSBgXx.js","assets/book-open-check-MRGo7G7N.js","assets/book-open-text-DbH9ctdn.js","assets/calendar-days-DxTXLoY1.js","assets/copy-DGXVGkhU.js","assets/dict-B158n_TE.js","assets/heart-C9x2WtGh.js","assets/highlighter-CXjIxUQy.js","assets/index-BgHdpEGj.css","assets/index-Cm0EowfQ.js","assets/key-round-DUfkeeH6.js","assets/message-square-text-GgH2aFtj.js","assets/pencil-2kqy1xwF.js","assets/refresh-ccw-C5-4rh6Y.js","assets/server-kLiRtX9r.js","assets/trash-Dl3mVDQ0.js","assets/triangle-exclamation-point-DMUtSCmK.js","manifest.webmanifest","favicon.svg","icon-192.png"]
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
