// Stay Concierge service worker.
// 개인정보·요청 데이터·API 응답은 캐시하지 않는다. 정적 자산과 앱 셸만 캐시한다.
// GitHub Pages 하위 경로(/stay-concierge/) 배포에서도 동작하게
// 등록 scope를 기준으로 경로를 계산한다.
const CACHE = 'stay-concierge-static-v4'
const SHELL_PATH = `${new URL(self.registration.scope).pathname}index.html`
const SCOPE_PATH = new URL(self.registration.scope).pathname
const STATIC_PATHS = [`${SCOPE_PATH}manifest.webmanifest`, `${SCOPE_PATH}icon.svg`]

function appPath(pathname) {
  if (SCOPE_PATH !== '/' && pathname.startsWith(SCOPE_PATH)) {
    return `/${pathname.slice(SCOPE_PATH.length)}`
  }
  return pathname
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        // 셸 precache가 실패해도 설치 자체는 막지 않는다(첫 navigation에서 채운다).
        Promise.allSettled([
          cache.addAll(STATIC_PATHS),
          cache.add(new Request(SHELL_PATH, { cache: 'reload' })),
        ]),
      )
      .then(() => self.skipWaiting()),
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
  const path = appPath(url.pathname)

  // 페이지 이동(navigation): 네트워크 우선, 오프라인이면 캐시된 앱 셸로
  // 폴백해 빈 화면 대신 앱(오프라인 안내·재시도)을 띄운다.
  // 셸 HTML만 캐시하고 안내·요청 데이터는 캐시하지 않는다.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone()
            void caches.open(CACHE).then((cache) => cache.put(SHELL_PATH, copy))
          }
          return response
        })
        .catch(async () => {
          const cache = await caches.open(CACHE)
          const shell =
            (await cache.match(SHELL_PATH)) || (await cache.match(SCOPE_PATH))
          return (
            shell ||
            new Response('Offline', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            })
          )
        }),
    )
    return
  }

  // 안내·요청·인증 등 데이터 경로는 항상 네트워크로 간다.
  if (path.startsWith('/g/') || path.startsWith('/auth') || url.pathname.includes('supabase')) {
    return
  }
  const isStaticAsset = path.startsWith('/assets/') || STATIC_PATHS.includes(url.pathname)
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
