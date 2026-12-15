// Only cache the static files in this application, scoped to this installation.
const PREFIX = 'park-ledger:' + self.registration.scope + ':'
const CACHE = PREFIX + 'v1'
const SHELL = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/maskable-512.png',
  './js/app.js', './js/dates.js', './js/model.js', './js/parser.js', './js/imports.js',
  './js/xlsx.js', './js/store.js', './js/icons.js', './js/views.js', './js/forms.js', './js/intake.js'
]
const allowed = new Set(SHELL.map(path => new URL(path, self.registration.scope).href))

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    await cache.addAll(SHELL.map(path => new Request(path, { cache: 'reload' })))
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  url.search = ''
  url.hash = ''
  if (!allowed.has(url.href)) return
  event.respondWith((async () => {
    const cache = await caches.open(CACHE)
    return await cache.match(url.href) || fetch(url.href)
  })())
})
