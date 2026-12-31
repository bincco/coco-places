/*
 * 코코플레이스 — 최소 Service Worker
 *
 * 안드로이드 Chrome 에서 공유(share_target) 대상으로 설치되는 WebAPK 가 되려면
 * 매니페스트와 함께 Service Worker(+ fetch 핸들러)가 필요하다.
 * 이 파일은 일반 요청을 가로채지도, 캐싱하지도 않는다 — 단 하나의 예외:
 *   POST /share-target (매니페스트 share_target 의 action)
 * 갤러리·캡처 이미지를 공유하면 그 이미지를 전용 Cache Storage 에 잠시 넣어 두고
 * 앱('/?shared_image=1')으로 303 리다이렉트한다. 앱이 캐시에서 꺼내 글자 인식(OCR)을 돌린다.
 * - /api/ 서버 함수·외부 이미지·검색 요청을 건드리지 않는다.
 * - 그 밖의 모든 요청(GET 내비게이션 포함)은 respondWith() 를 쓰지 않아 브라우저가 원래대로 네트워크로 보낸다.
 */

const SHARE_TARGET_PATH = '/share-target'
const SHARE_CACHE = 'coco-share-target-v1'
const SHARE_CACHE_KEY = '/__shared-image__'
const IMAGE_NAME_RE = /\.(png|jpe?g|webp|heic|heif|gif|bmp)$/i

self.addEventListener('install', () => {
  // 새 버전을 기다리지 않고 바로 활성화한다
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

/** 공유된 File/Blob 이 이미지인지 (type 이 비어 오는 안드로이드 공유도 파일 이름으로 판별) */
function isImageFile(file) {
  if (!file) return false
  const type = String(file.type || '').toLowerCase()
  if (type.startsWith('image/')) return true
  const name = String(file.name || '')
  return IMAGE_NAME_RE.test(name)
}

function textField(formData, key) {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim() : ''
}

function redirectTo(pathAndQuery) {
  return Response.redirect(new URL(pathAndQuery, self.location.origin).href, 303)
}

/**
 * share_target POST(multipart/form-data) 처리.
 * - 이미지가 있으면 Cache Storage(SHARE_CACHE, SHARE_CACHE_KEY)에 Content-Type·파일명과 함께 저장하고
 *   '/?shared_image=1' 로 보낸다. (앱이 꺼내 장소 담기 모달에서 바로 OCR)
 * - 이미지 없이 링크·텍스트만 오면 기존 GET 공유와 같은 '/?title=…&text=…&url=…' 로 보낸다.
 * - 그 밖의 오류는 안전하게 '/' 로 보낸다.
 */
async function handleShareTarget(request) {
  try {
    const formData = await request.formData()

    // 매니페스트 params.files 의 이름은 'images'. 혹시 다른 이름으로 와도 File/Blob 을 찾아본다.
    let image = null
    const named = formData.getAll('images').filter((entry) => typeof entry !== 'string' && entry)
    image = named.find(isImageFile) || null
    if (!image) {
      for (const value of formData.values()) {
        if (typeof value !== 'string' && isImageFile(value)) {
          image = value
          break
        }
      }
    }

    if (image) {
      const type = String(image.type || '').toLowerCase()
      const contentType = type.startsWith('image/') ? type : 'image/jpeg'
      const fileName = String(image.name || 'shared-image.jpg')
      const cache = await caches.open(SHARE_CACHE)
      const headers = new Headers({
        'Content-Type': contentType,
        'X-File-Name': encodeURIComponent(fileName),
      })
      await cache.put(
        new Request(new URL(SHARE_CACHE_KEY, self.location.origin).href),
        new Response(image, { status: 200, headers }),
      )
      return redirectTo('/?shared_image=1')
    }

    const params = new URLSearchParams()
    const title = textField(formData, 'title')
    const text = textField(formData, 'text')
    const url = textField(formData, 'url')
    if (title) params.set('title', title)
    if (text) params.set('text', text)
    if (url) params.set('url', url)
    const query = params.toString()
    return redirectTo(query ? `/?${query}` : '/')
  } catch (err) {
    return redirectTo('/')
  }
}

// Chrome 설치 조건(매니페스트 + Service Worker + fetch 핸들러)을 채우는 핸들러.
// POST /share-target 하나만 응답하고, 나머지 모든 요청은 그대로 통과시킨다.
self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'POST') return
  let url
  try {
    url = new URL(request.url)
  } catch (err) {
    return
  }
  if (url.origin !== self.location.origin) return
  if (url.pathname !== SHARE_TARGET_PATH) return
  event.respondWith(handleShareTarget(request))
})

/* ============================================================
 * 공유방 웹 푸시 알림 (2026-12-31)
 *   - 서버(/api/push-notify)가 보낸 JSON { title, body, url, tag, kind, roomId, icon, badge } 를 알림으로 띄운다.
 *   - 알림을 누르면 이미 열린 코코플레이스 창이 있으면 앱에 메시지를 보내 그 공유방을 바로 연다(ack 없으면
 *     창을 /?room=<id> 로 이동). 열린 창이 없으면 새 창(PWA 에서는 홈 화면 앱)으로 연다.
 *   - 위 share_target 핸들러와는 완전히 별개라 기존 공유 기능은 그대로 동작한다.
 * ============================================================ */
const PUSH_OPEN_MESSAGE = 'coco-push-open'

self.addEventListener('push', (event) => {
  let data = {}
  try {
    if (event.data) {
      data = event.data.json()
    }
  } catch (err) {
    try {
      data = { body: event.data ? event.data.text() : '' }
    } catch (e) {
      data = {}
    }
  }
  if (!data || typeof data !== 'object') data = {}
  const title = (typeof data.title === 'string' && data.title.trim()) || '코코플레이스'
  const body = typeof data.body === 'string' ? data.body : ''
  const url = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/'
  const tag = typeof data.tag === 'string' && data.tag ? data.tag : 'coco-room'
  const options = {
    body,
    icon: typeof data.icon === 'string' && data.icon ? data.icon : '/icon-192.png?v=2',
    badge: typeof data.badge === 'string' && data.badge ? data.badge : '/icon-192.png?v=2',
    tag,
    renotify: false,
    data: {
      url,
      roomId: typeof data.roomId === 'string' ? data.roomId : '',
      kind: typeof data.kind === 'string' ? data.kind : '',
    },
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

/** 열린 창에 방을 열라는 메시지를 보내고, 앱이 받았다고 답하면 true (350ms 안에 답이 없으면 false) */
function askClientToOpenRoom(client, payload) {
  return new Promise((resolve) => {
    try {
      const channel = new MessageChannel()
      const timer = setTimeout(() => resolve(false), 350)
      channel.port1.onmessage = (ev) => {
        clearTimeout(timer)
        resolve(Boolean(ev.data && ev.data.ok))
      }
      client.postMessage({ type: PUSH_OPEN_MESSAGE, roomId: payload.roomId, url: payload.url }, [channel.port2])
    } catch (err) {
      resolve(false)
    }
  })
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = (event.notification && event.notification.data) || {}
  const url = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/'
  const absoluteUrl = new URL(url, self.location.origin).href
  const payload = { roomId: typeof data.roomId === 'string' ? data.roomId : '', url }

  event.waitUntil(
    (async () => {
      let windows = []
      try {
        windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      } catch (err) {
        windows = []
      }
      const appWindows = windows.filter((client) => {
        try {
          return new URL(client.url).origin === self.location.origin
        } catch (err) {
          return false
        }
      })
      if (appWindows.length === 0) {
        await self.clients.openWindow(absoluteUrl)
        return
      }
      const target = appWindows.find((client) => client.focused) || appWindows[appWindows.length - 1]
      try {
        const acked = await askClientToOpenRoom(target, payload)
        if (acked) {
          await target.focus()
          return
        }
      } catch (err) {
        // 아래 navigate/openWindow 로 이어서 처리한다
      }
      try {
        await target.focus()
        if (typeof target.navigate === 'function') {
          await target.navigate(absoluteUrl)
          return
        }
      } catch (err) {
        // openWindow 로 이어서 처리한다
      }
      await self.clients.openWindow(absoluteUrl)
    })(),
  )
})
