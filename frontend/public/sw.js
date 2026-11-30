/* Forma service worker.
 *
 * Strategies:
 *  - navigation: network-first, fallback to the cached app shell (SPA routes);
 *  - hashed build assets and media: cache-first with a background refresh;
 *  - /api and /auth: never cached, always network.
 * A new worker activates immediately and the page reloads once, so the app
 * updates without reinstalling. Bump VERSION when the shell contract changes.
 */

const VERSION = 'forma-2026-11-30-3'
const SHELL_CACHE = `forma-shell-${VERSION}`
const ASSET_CACHE = `forma-assets-${VERSION}`
const ASSET_LIMIT = 120

const SHELL_URLS = [
  '/',
  '/icons/manifest.json',
  '/favicon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
  '/icons/apple-touch-icon.png',
]

const NETWORK_ONLY = [/^\/api\//, /^\/auth\//, /^\/healthz$/, /^\/sw\.js$/]
const ASSET_RE = /\.(?:js|mjs|css|png|jpe?g|webp|avif|gif|svg|ico|woff2?|ttf|otf|mp3|ogg|json|webmanifest)$/i

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE)
      await Promise.all(
        SHELL_URLS.map(async (url) => {
          try {
            await cache.add(new Request(url, { cache: 'reload' }))
          } catch {
            /* One missing shell file must not block the install. */
          }
        }),
      )
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== ASSET_CACHE)
          .map((key) => caches.delete(key)),
      )
      await self.clients.claim()
    })(),
  )
})

async function trimAssets() {
  const cache = await caches.open(ASSET_CACHE)
  const keys = await cache.keys()
  if (keys.length <= ASSET_LIMIT) return
  await Promise.all(keys.slice(0, keys.length - ASSET_LIMIT).map((key) => cache.delete(key)))
}

async function navigationResponse(request) {
  try {
    const response = await fetch(request)
    if (response && response.ok) {
      const cache = await caches.open(SHELL_CACHE)
      await cache.put('/', response.clone())
    }
    return response
  } catch {
    const cache = await caches.open(SHELL_CACHE)
    return (
      (await cache.match(request)) ||
      (await cache.match('/')) ||
      new Response(
        '<!doctype html><meta charset="utf-8"><title>Forma</title><p style="font-family:system-ui;padding:24px">Нет сети. Откройте Forma снова, когда соединение вернётся.</p>',
        { headers: { 'Content-Type': 'text/html; charset=utf-8' }, status: 503 },
      )
    )
  }
}

async function assetResponse(event) {
  const { request } = event
  const cache = await caches.open(ASSET_CACHE)
  const cached = await cache.match(request)
  const network = fetch(request)
    .then(async (response) => {
      if (response && (response.ok || response.type === 'opaque')) {
        await cache.put(request, response.clone())
        await trimAssets()
      }
      return response
    })
    .catch(() => null)
  if (cached) {
    event.waitUntil(network)
    return cached
  }
  return (await network) || Response.error()
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (NETWORK_ONLY.some((pattern) => pattern.test(url.pathname))) return
  if (request.mode === 'navigate') {
    event.respondWith(navigationResponse(request))
    return
  }
  if (ASSET_RE.test(url.pathname)) {
    event.respondWith(assetResponse(event))
  }
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting()
  }
})

/* Web Push wiring. iOS delivers these only to an installed Home Screen app
 * (16.4+), so a server with VAPID keys must exist before subscribing users. */
self.addEventListener('push', (event) => {
  let payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch {
    payload = { body: event.data ? event.data.text() : '' }
  }
  const title = payload.title || 'Forma'
  const options = {
    body: payload.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    lang: 'ru',
    data: { url: payload.url || '/' },
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of clients) {
        if (client.url === target && 'focus' in client) {
          await client.focus()
          return
        }
      }
      const existing = clients[0]
      if (existing && 'navigate' in existing) {
        await existing.navigate(target)
        await existing.focus()
        return
      }
      await self.clients.openWindow(target)
    })(),
  )
})
