/*
 * 코코플레이스 — 최소 Service Worker
 *
 * 안드로이드 Chrome 에서 공유(share_target) 대상으로 설치되는 WebAPK 가 되려면
 * 매니페스트와 함께 Service Worker(+ fetch 핸들러)가 필요하다.
 * 이 파일은 아무 요청도 가로채지도, 아무것도 캐싱하지도 않는 순수 패스스루다.
 * - /api/ 서버 함수·외부 이미지·검색 요청을 건드리지 않는다.
 * - 캐시가 없으므로 옛 버전이 남거나 새 배포가 가려지는 일이 없다.
 */
self.addEventListener('install', () => {
  // 새 버전을 기다리지 않고 바로 활성화한다
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

// Chrome 설치 조건(매니페스트 + Service Worker + fetch 핸들러)을 채우기 위한 빈 핸들러.
// respondWith() 를 쓰지 않으므로 모든 요청은 브라우저가 원래대로 네트워크로 보낸다.
self.addEventListener('fetch', () => {})
