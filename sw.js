/* Shelfwise service worker: keeps the app and the books you open on this device, so they work without a connection.
 * The build fills in VERSION and SHELL (vite.config.ts). */
const VERSION = 'af4d72cf454b'
const SHELL = ["assets/AccountPage-CvtQ_2kH.js","assets/AddFineModal-CLv7A76c.js","assets/AdminPage-BpKGKE5n.js","assets/BookDetailPage-jiCl8WYX.js","assets/BookEditorPage-XdUsILaw.js","assets/CirculationPage-CHmBSrta.js","assets/ConfirmButton-F0r6OovI.js","assets/DashboardPage-zVMV6mDc.js","assets/DiscoverPage-7SXMuI5s.js","assets/FinesPage-Cp445kCy.js","assets/FinesTable-DZkKtXji.js","assets/GoalCard-CAuog4-7.js","assets/GoalsPage-C9gGWcc3.js","assets/HoldsPage-CDymiar4.js","assets/HoldsTable-BVqr69wn.js","assets/LandingPage-CO1H8QHy.js","assets/LibrarianPage-BWmLF2fL.js","assets/LoansTable-xJttnEz6.js","assets/MemberDetailPage-BBViKhkW.js","assets/MembersPage-5t3JRIB3.js","assets/NotificationsPage-BzGNQ8xa.js","assets/PaidBooksPage-CjDjclLl.js","assets/ReaderPage-CaTyfL2k.js","assets/ReaderPage-DW-ynOY1.css","assets/Reveal-D7K3oJxW.js","assets/SettingsPage-CJO4LGCr.js","assets/SetupPage-BSy-uFEZ.js","assets/ShelfPage-AbKvZMj-.js","assets/StatCard-FVA6vHK_.js","assets/StatusBadge-kZhfvpg9.js","assets/arrow-left-BkCNVrmh.js","assets/arrow-up-from-line-C_5r6cTx.js","assets/book-open-check-D2RG-zNI.js","assets/book-open-text-CTanXJxC.js","assets/calendar-days-BW836c-i.js","assets/copy-CZqPlbr6.js","assets/dict-B158n_TE.js","assets/heart-CqVv1Ca2.js","assets/highlighter-DaSWGYkH.js","assets/index-BHKd7zI_.js","assets/index-SNFRNf6g.css","assets/key-round-DhjhS6Hi.js","assets/message-square-text-B0FjKE0M.js","assets/pencil-w6LKZhcJ.js","assets/refresh-ccw-Cpi5-2Nt.js","assets/server-BaensrbA.js","assets/trash-bTp-0e_O.js","assets/triangle-exclamation-point-DK5JzW7T.js","manifest.webmanifest","favicon.svg","icon-192.png"]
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
