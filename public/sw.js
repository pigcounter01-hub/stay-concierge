// Stay Concierge service worker.
// 개인정보·요청 데이터·API 응답은 캐시하지 않는다. 정적 자산만 캐시한다.
const CACHE = 'stay-concierge-static-v1'
const STATIC_PATHS = ['/manifest.webmanifest', '/icon.svg']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(STATIC_PATHS)).then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  // 안내·요청·인증 등 데이터 경로는 항상 네트워크로 간다.
  if (
    url.pathname.startsWith('/g/') ||
    url.pathname.startsWith('/auth') ||
    url.pathname.includes('supabase')
  ) {
    return
  }
  const isStaticAsset =
    url.pathname.startsWith('/assets/') || STATIC_PATHS.includes(url.pathname)
  if (!isStaticAsset) return
  event.respondWith(
    caches.match(event.request).then(
      (cached) =>
        cached ||
        fetch(event.request).then((response) => {
          if (response.ok) {
            const copy = response.clone()
            void caches.open(CACHE).then((cache) => cache.put(event.request, copy))
          }
          return response
        }),
    ),
  )
})
