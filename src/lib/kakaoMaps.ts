/**
 * 카카오맵(Kakao Maps JS SDK) 동적 로더와 최소 타입 정의.
 *
 * - `VITE_KAKAO_JS_KEY` 가 있을 때만 `sdk.js?appkey=...&autoload=false` 를 불러온다.
 * - 로드 실패·타임아웃·키 없음이면 호출한 쪽(MapPage)이 기존 Leaflet/CARTO 지도를 그대로 쓴다.
 * - 타입은 이 앱이 실제로 쓰는 범위(지도·커스텀 오버레이·폴리라인·이벤트)만 선언한다.
 */

export interface KakaoLatLng {
  getLat(): number
  getLng(): number
}

export interface KakaoLatLngBounds {
  extend(latlng: KakaoLatLng): void
  getSouthWest(): KakaoLatLng
  getNorthEast(): KakaoLatLng
}

export interface KakaoMap {
  getLevel(): number
  setLevel(level: number): void
  getCenter(): KakaoLatLng
  setCenter(latlng: KakaoLatLng): void
  panTo(latlng: KakaoLatLng): void
  setBounds(bounds: KakaoLatLngBounds, paddingTop?: number, paddingRight?: number, paddingBottom?: number, paddingLeft?: number): void
  relayout(): void
}

export interface KakaoCustomOverlay {
  setMap(map: KakaoMap | null): void
  setPosition(position: KakaoLatLng): void
  setZIndex(zIndex: number): void
  setVisible(visible: boolean): void
}

export interface KakaoPolyline {
  setMap(map: KakaoMap | null): void
}

export interface KakaoMouseEvent {
  latLng: KakaoLatLng
  point?: { x: number; y: number }
}

export interface KakaoCustomOverlayOptions {
  map?: KakaoMap | null
  position: KakaoLatLng
  content: HTMLElement | string
  xAnchor?: number
  yAnchor?: number
  zIndex?: number
  clickable?: boolean
}

export interface KakaoPolylineOptions {
  map?: KakaoMap | null
  path: KakaoLatLng[]
  strokeWeight?: number
  strokeColor?: string
  strokeOpacity?: number
  strokeStyle?: 'solid' | 'dotted' | 'dashed' | 'dashdot' | 'longdash' | 'longdashdot' | 'twodash'
  zIndex?: number
}

export interface KakaoNamespace {
  maps: {
    Map: new (container: HTMLElement, options: { center: KakaoLatLng; level: number }) => KakaoMap
    LatLng: new (lat: number, lng: number) => KakaoLatLng
    LatLngBounds: new () => KakaoLatLngBounds
    CustomOverlay: new (options: KakaoCustomOverlayOptions) => KakaoCustomOverlay
    Polyline: new (options: KakaoPolylineOptions) => KakaoPolyline
    event: {
      addListener(target: unknown, type: string, handler: (event: KakaoMouseEvent) => void): void
      removeListener(target: unknown, type: string, handler: (event: KakaoMouseEvent) => void): void
    }
    load(callback: () => void): void
  }
}

declare global {
  interface Window {
    kakao?: KakaoNamespace
  }
}

/** 카카오맵 JS SDK 는 레벨 1(가장 확대) ~ 14(가장 축소) */
export const KAKAO_MIN_LEVEL = 1
export const KAKAO_MAX_LEVEL = 14
/** Leaflet 줌(3~20) ↔ 카카오 레벨(1~14) 대응 — Leaflet 13 ≈ 카카오 7 */
export function leafletZoomToKakaoLevel(zoom: number): number {
  return Math.max(KAKAO_MIN_LEVEL, Math.min(KAKAO_MAX_LEVEL, Math.round(20 - zoom)))
}
export function kakaoLevelToZoom(level: number): number {
  return Math.max(3, Math.min(20, Math.round(20 - level)))
}

/** 카카오맵은 국내 지도가 기준 — 대한민국(제주·울릉·독도 포함) 범위 밖 좌표만 있으면 기존 지도를 쓴다 */
export function isInKorea(lat: number, lng: number): boolean {
  return lat >= 32.5 && lat <= 39.5 && lng >= 124 && lng <= 132.5
}

const SDK_URL = 'https://dapi.kakao.com/v2/maps/sdk.js'
const SDK_TIMEOUT_MS = 8000
let pending: { key: string; promise: Promise<KakaoNamespace> } | null = null

function runAutoload(kakao: KakaoNamespace, timeoutMs: number): Promise<KakaoNamespace> {
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = window.setTimeout(() => {
      if (settled) return
      settled = true
      reject(new Error('kakao.maps.load timeout'))
    }, timeoutMs)
    try {
      kakao.maps.load(() => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        if (kakao.maps.Map && kakao.maps.CustomOverlay && kakao.maps.Polyline) resolve(kakao)
        else reject(new Error('kakao.maps incomplete'))
      })
    } catch (err) {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      reject(err instanceof Error ? err : new Error(String(err)))
    }
  })
}

/**
 * 카카오맵 SDK 를 한 번만 불러온다. 실패 결과도 캐시해 같은 세션에서 반복 요청하지 않는다.
 * 이미 전역 `window.kakao.maps` 가 준비돼 있으면(테스트 스텁 포함) 스크립트 없이 바로 쓴다.
 */
export function loadKakaoMapsSdk(appKey: string, timeoutMs: number = SDK_TIMEOUT_MS): Promise<KakaoNamespace> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('browser only'))
  }
  const existing = window.kakao
  // autoload=false 로 막 불러온 SDK 는 `kakao.maps.load` 만 먼저 있고 Map·CustomOverlay 같은 클래스는
  // load(cb) 가 끝나야 생긴다 — 그래서 Map 존재 여부가 아니라 load 함수 유무로 판단한다.
  if (existing?.maps?.load) {
    return runAutoload(existing, timeoutMs)
  }
  if (pending && pending.key === appKey) return pending.promise

  const promise = new Promise<KakaoNamespace>((resolve, reject) => {
    const script = document.createElement('script')
    script.async = true
    script.defer = true
    script.dataset.kakaoMapsSdk = 'true'
    script.src = `${SDK_URL}?appkey=${encodeURIComponent(appKey)}&autoload=false`

    let settled = false
    const cleanup = () => {
      window.clearTimeout(timer)
      script.onload = null
      script.onerror = null
    }
    const fail = (err: unknown) => {
      if (settled) return
      settled = true
      cleanup()
      script.remove()
      reject(err instanceof Error ? err : new Error(String(err)))
    }
    const timer = window.setTimeout(() => fail(new Error('kakao maps sdk timeout')), timeoutMs)

    script.onload = () => {
      if (settled) return
      const kakao = window.kakao
      if (!kakao?.maps?.load) {
        fail(new Error('kakao.maps unavailable'))
        return
      }
      runAutoload(kakao, timeoutMs).then(
        (ns) => {
          if (settled) return
          settled = true
          cleanup()
          resolve(ns)
        },
        (err) => fail(err),
      )
    }
    script.onerror = () => fail(new Error('kakao maps sdk script error'))
    document.head.appendChild(script)
  })

  pending = { key: appKey, promise }
  return promise
}
