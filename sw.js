/* Shelfwise service worker: keeps the app and the books you open on this device, so they work without a connection.
 * The build fills in VERSION and SHELL (vite.config.ts). */
const VERSION = '34468bea5ed4'
const SHELL = ["assets/AccountPage-DOunCdzR.js","assets/AddFineModal-B66LwlPx.js","assets/AdminPage-Cj9mXZIP.js","assets/BookDetailPage-BBB36djx.js","assets/BookEditorPage-Cueq8ooH.js","assets/CirculationPage-CqqjmBaa.js","assets/ConfirmButton-ZUmKOkWJ.js","assets/DashboardPage-CCTxpM3A.js","assets/DiscoverPage-OHAFF1SO.js","assets/FinesPage-vJ7drjFv.js","assets/FinesTable-BDOeqXt2.js","assets/GoalCard-DXHcrOFQ.js","assets/GoalsPage-DmyfPG3q.js","assets/HoldsPage-B1X2vYAA.js","assets/HoldsTable-B1Mlu6I0.js","assets/LandingPage-W6wuExZd.js","assets/LibrarianPage-CUwyDwm4.js","assets/LoansTable-BPrL_pLj.js","assets/MemberDetailPage-BHnHoVOc.js","assets/MembersPage-CnNrFs1k.js","assets/NotificationsPage-nm6aZVuo.js","assets/PaidBooksPage-BPZDAK7F.js","assets/ReaderPage-Bvse9d7n.js","assets/ReaderPage-CEYllmFQ.css","assets/Reveal-Bd4tNtfX.js","assets/SettingsPage-B45vq6Ni.js","assets/SetupPage-DH21EefW.js","assets/ShelfPage-BxayoQM_.js","assets/StatCard-D9YN7DE9.js","assets/StatusBadge-DRe_bUZE.js","assets/arrow-left-8LJzdZPz.js","assets/book-open-check-BPdfLAU4.js","assets/book-open-text-BBM8uHRG.js","assets/calendar-days-DrOgYxVG.js","assets/copy-CloqKBnb.js","assets/dict-B158n_TE.js","assets/heart-o_rLoDG-.js","assets/highlighter-TylbbrlA.js","assets/index-DGUJsDMA.css","assets/index-DJsz1Kqd.js","assets/key-round-BIEnKSXt.js","assets/message-square-text-g_eH5sPD.js","assets/pencil-qfVwtNDc.js","assets/refresh-ccw-bjvUGPof.js","assets/server-ccmgp26Q.js","assets/trash-B9wSwXmC.js","assets/triangle-exclamation-point-B01vVaDd.js","manifest.webmanifest","favicon.svg","icon-192.png"]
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
