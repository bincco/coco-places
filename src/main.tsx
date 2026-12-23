import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'leaflet/dist/leaflet.css'
import './styles.css'
import App from './App'
import { applyTheme, loadThemeMode } from './lib/theme'

// 첫 그리기 전에 저장된 화면 모드(기기 설정 · 라이트 · 다크)를 한 번 더 맞춘다 (index.html 인라인 스크립트와 같은 규칙)
applyTheme(loadThemeMode())

// ------------------------------------------------------------
// 일반 화면의 핀치 줌(두 손가락 확대·축소) 차단
// - iOS Safari / 홈 화면 앱(PWA)은 viewport 의 user-scalable=no 를 무시하고
//   gesturestart·gesturechange·gestureend 로 핀치 줌을 일으키므로 문서에서 막습니다.
// - 포토맵(/map)의 지도(.leaflet-container · 카카오맵 .kakao-host) 안에서는 지도 핀치 줌이 그대로 동작하도록
//   이벤트가 지도 안에서 시작된 경우에는 preventDefault() 를 호출하지 않습니다.
// - 2손가락 이상 touchmove 도 지도 밖에서만 막습니다. 단일 손가락 스크롤·모달 스와이프 닫기·
//   드래그 순서 변경은 건드리지 않습니다.
// ------------------------------------------------------------
const isInsideLeafletMap = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('.leaflet-container, .kakao-host') !== null

const blockGestureOutsideMap = (event: Event): void => {
  if (!isInsideLeafletMap(event.target)) {
    event.preventDefault()
  }
}

for (const type of ['gesturestart', 'gesturechange', 'gestureend'] as const) {
  document.addEventListener(type, blockGestureOutsideMap, { passive: false })
}

document.addEventListener(
  'touchmove',
  (event: TouchEvent) => {
    if (event.touches.length > 1 && !isInsideLeafletMap(event.target)) {
      event.preventDefault()
    }
  },
  { passive: false },
)

// 안드로이드 Chrome 에서 홈 화면 앱(WebAPK) 설치·공유(share_target)가 되려면 Service Worker 가 필요하다.
// public/sw.js 는 요청을 가로채거나 캐싱하지 않는 단순 패스스루라 앱 동작에는 영향을 주지 않는다.
// 개발 서버(HMR)에서는 등록하지 않고 배포 빌드에서만 등록한다.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('[코코플레이스] Service Worker 등록 실패:', err)
    })
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
