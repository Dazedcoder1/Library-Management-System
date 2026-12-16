/* Shelfwise service worker: keeps the app and the books you open on this device, so they work without a connection.
 * The build fills in VERSION and SHELL (vite.config.ts). */
const VERSION = '12f46859044b'
const SHELL = ["assets/AccountPage-wwoIYnIZ.js","assets/AddFineModal-2Whvw9zi.js","assets/AdminPage-luQTe7cn.js","assets/BookDetailPage-CQtSvW5f.js","assets/BookEditorPage-qGaGdaPx.js","assets/CirculationPage-D96wL_Eb.js","assets/ConfirmButton-C8waDwdV.js","assets/DashboardPage-D_mptewJ.js","assets/DiscoverPage-CNMGVEEg.js","assets/FinesPage-BeoEgN6A.js","assets/FinesTable-KBUz8H_c.js","assets/GoalCard-BV3NAzHq.js","assets/GoalsPage-4hkzEv8H.js","assets/HoldsPage-BHUW1ddO.js","assets/HoldsTable-DccW64IJ.js","assets/LandingPage-XoqgN-GT.js","assets/LibrarianPage-DcxKgopM.js","assets/LoansTable-1aQfjncH.js","assets/MemberDetailPage-y5j8ZsqE.js","assets/MembersPage-rlg-O5tD.js","assets/NotificationsPage-U-r12qQv.js","assets/PaidBooksPage-DEMf7yIs.js","assets/ReaderPage-CSgLtJ-v.js","assets/ReaderPage-DW-ynOY1.css","assets/Reveal-C_LTfl80.js","assets/SettingsPage-CXZQTn2S.js","assets/SetupPage-BvucNd5R.js","assets/ShelfPage-DON10FIT.js","assets/StatCard-Dtt4h9U2.js","assets/StatusBadge-ymEEO8oR.js","assets/arrow-left-bNK0Z29a.js","assets/book-open-check-DkFtvJjU.js","assets/book-open-text-BOLUJ2Ci.js","assets/calendar-days-CpRawyxz.js","assets/copy-Ba4iiyFb.js","assets/dict-B158n_TE.js","assets/heart-Bn_32-Za.js","assets/highlighter-BTc2IdTe.js","assets/index-1m85ng_E.css","assets/index-Ch3R2E41.js","assets/key-round-cbbarYBm.js","assets/message-square-text-C_AJZ70y.js","assets/pencil-BMRonHNe.js","assets/refresh-ccw-C_iJlkLa.js","assets/server-B1h1AhkB.js","assets/trash-DOyT3sB8.js","assets/triangle-exclamation-point-CyQUs0XB.js","manifest.webmanifest","favicon.svg","icon-192.png"]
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
