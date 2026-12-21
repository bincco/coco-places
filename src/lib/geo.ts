/**
 * 코코플레이스 — 위치·거리 유틸
 * Haversine 공식으로 두 위도·경도 사이의 직선 거리(미터)를 계산하고,
 * 브라우저 현재 위치(Geolocation)를 Promise 로 감싸 BoardPage 의 「📍 가까운 순」에 씁니다.
 */

export interface LatLng {
  lat: number
  lng: number
}

const EARTH_RADIUS_M = 6371000

function toRad(deg: number): number {
  return (deg * Math.PI) / 180
}

/** 두 좌표 사이의 대원 거리(미터) — Haversine */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2)
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

/**
 * 거리 배지 문구 — 1km 미만은 `350m`(100m 이상은 10m 단위 반올림), 이상은 `1.4km`.
 * 100km 이상은 소수점 없이 `128km`.
 */
export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return ''
  if (meters < 1000) {
    const rounded = meters >= 100 ? Math.round(meters / 10) * 10 : Math.round(meters)
    return `${rounded}m`
  }
  const km = meters / 1000
  if (km >= 100) return `${Math.round(km)}km`
  return `${km.toFixed(1)}km`
}

/** 장소에 유효한 좌표가 있는지 */
export function hasCoords(place: { lat: number | null; lng: number | null }): place is { lat: number; lng: number } {
  return (
    typeof place.lat === 'number' &&
    Number.isFinite(place.lat) &&
    typeof place.lng === 'number' &&
    Number.isFinite(place.lng)
  )
}

/** 현재 위치를 한 번 가져옵니다(최대 age 60초 캐시 허용). 실패 시 GeolocationPositionError 를 그대로 reject */
export function getCurrentPosition(timeoutMs = 10000): Promise<LatLng> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      reject(new Error('이 기기에서는 위치 기능을 지원하지 않아요.'))
      return
    }
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        (err) => reject(err),
        { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 60000 },
      )
    } catch (err) {
      reject(err)
    }
  })
}

/** Geolocation 오류를 사용자에게 보여 줄 한국어 안내 문구로 바꿉니다 */
export function describeGeolocationError(err: unknown): string {
  const code = (err as { code?: number } | null)?.code
  if (code === 1) return '위치 권한이 필요해요. 브라우저 설정에서 위치 권한을 허용해 주세요.'
  if (code === 2) return '현재 위치를 확인할 수 없어요. 잠시 후 다시 시도해 주세요.'
  if (code === 3) return '현재 위치를 찾는 데 시간이 오래 걸려요. 다시 시도해 주세요.'
  if (err instanceof Error && err.message) return err.message
  return '현재 위치를 가져오지 못했어요. 잠시 후 다시 시도해 주세요.'
}
