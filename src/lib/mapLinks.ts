import { inferRegionFromAddress } from './kakao'

/**
 * 지도 링크(map_url)·SNS/홈페이지 링크(url) 구분과 지도 앱 4종 링크 생성.
 * 구버전 데이터(url 칸에 지도 도메인 주소만 들어 있던 장소)는 map_url 이 비어 있을 때
 * url 을 지도 링크로 대신 활용합니다.
 *
 * Place 뿐 아니라 코스 스탑·룰렛 결과처럼 이름·지역·좌표만 있는 대상도 지도/길찾기 링크를 만들 수 있게
 * 최소 정보(MapTarget)만 받는다.
 */

export interface MapTarget {
  title: string
  region?: string
  map_url?: string
  url?: string
  lat: number | null
  lng: number | null
}

export type MapProviderId = 'kakao' | 'naver' | 'tmap' | 'google'

export interface MapChoice {
  id: MapProviderId
  label: string
  href: string
  /** 모바일 앱 전용 딥링크 안내 (티맵 등) */
  note?: string
  /** 새 탭으로 여는 일반 웹 링크 여부 (tmap:// 같은 앱 딥링크는 false) */
  external: boolean
}

export interface LinkButtonInfo {
  label: string
  kind: 'instagram' | 'blog' | 'youtube' | 'web' | 'none'
  disabled: boolean
}

/** 지도 전용 도메인인지 판별합니다. (map.kakao.com, place.map.kakao.com, map.naver.com, naver.me, maps.app.goo.gl, google.com/maps) */
export function isMapUrl(url: string | null | undefined): boolean {
  const raw = (url ?? '').trim()
  if (!raw) return false
  let host = ''
  let path = ''
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    host = parsed.hostname.toLowerCase()
    path = parsed.pathname.toLowerCase()
  } catch {
    return /(map\.kakao\.com|place\.map\.kakao\.com|map\.naver\.com|naver\.me\/|maps\.app\.goo\.gl|google\.[a-z.]+\/maps)/i.test(
      raw,
    )
  }
  if (host === 'map.kakao.com' || host.endsWith('.map.kakao.com')) return true
  if (host === 'place.map.kakao.com' || host.endsWith('.place.map.kakao.com')) return true
  if (host === 'map.naver.com' || host.endsWith('.map.naver.com')) return true
  if (host === 'naver.me') return true
  if (host === 'maps.app.goo.gl' || host.endsWith('.maps.app.goo.gl')) return true
  if (/(^|\.)google\.[a-z.]+$/.test(host) && path.startsWith('/maps')) return true
  return false
}

/** 지도에 쓸 수 있는 링크: map_url 우선, 없으면 구버전 url 이 지도 도메인일 때 그 url */
export function getPlaceMapUrl(place: Pick<MapTarget, 'map_url' | 'url'>): string {
  const direct = (place.map_url ?? '').trim()
  if (direct) return direct
  const legacy = (place.url ?? '').trim()
  if (legacy && isMapUrl(legacy)) return legacy
  return ''
}

/** 하단 SNS·홈페이지 버튼에 쓸 링크: 지도 도메인 주소(구버전 지도 링크 포함)는 제외 */
export function getPlaceLinkUrl(place: Pick<MapTarget, 'map_url' | 'url'>): string {
  const url = (place.url ?? '').trim()
  if (!url) return ''
  if (isMapUrl(url)) return ''
  return url
}

export function hasCoords(place: Pick<MapTarget, 'lat' | 'lng'>): boolean {
  return (
    typeof place.lat === 'number' &&
    typeof place.lng === 'number' &&
    Number.isFinite(place.lat) &&
    Number.isFinite(place.lng)
  )
}

/** 지도 선택 팝업을 열 수 있는지 (map_url 또는 좌표가 있는지) */
export function hasMapData(place: Pick<MapTarget, 'map_url' | 'url' | 'lat' | 'lng'>): boolean {
  return Boolean(getPlaceMapUrl(place)) || hasCoords(place)
}

/** 하단 링크 버튼 문구를 도메인에 따라 정합니다. */
export function getLinkButtonInfo(url: string | null | undefined): LinkButtonInfo {
  const raw = (url ?? '').trim()
  if (!raw) return { label: '링크 없음', kind: 'none', disabled: true }

  let host = ''
  try {
    host = new URL(raw).hostname.toLowerCase()
  } catch {
    host = ''
  }
  const matches = (domain: string) => host === domain || host.endsWith(`.${domain}`)

  if (matches('instagram.com') || matches('instagr.am')) {
    return { label: '인스타 ↗', kind: 'instagram', disabled: false }
  }
  if (matches('blog.naver.com') || matches('tistory.com') || matches('brunch.co.kr')) {
    return { label: '블로그 ↗', kind: 'blog', disabled: false }
  }
  if (matches('youtube.com') || matches('youtu.be')) {
    return { label: '유튜브 ↗', kind: 'youtube', disabled: false }
  }
  return { label: '바로가기 ↗', kind: 'web', disabled: false }
}

/** 📍 지역 태그를 눌렀을 때 보여 줄 지도 앱 4종 선택지 */
export function buildMapChoices(place: MapTarget): MapChoice[] {
  const title = place.title.trim() || '장소'
  const regionRaw = (place.region ?? '').trim()
  const region = inferRegionFromAddress(regionRaw) || regionRaw
  const encodedTitle = encodeURIComponent(title)
  const encodedTitleWithRegion = encodeURIComponent(region ? `${region} ${title}` : title)
  const coords = hasCoords(place)
  const lat = coords ? (place.lat as number) : 0
  const lng = coords ? (place.lng as number) : 0

  const mapUrl = getPlaceMapUrl(place)
  const kakaoHref =
    mapUrl || (coords ? `https://map.kakao.com/link/map/${encodedTitle},${lat},${lng}` : `https://map.kakao.com/link/search/${encodedTitle}`)

  const naverHref = `https://map.naver.com/p/search/${encodedTitleWithRegion}`

  const tmapHref = coords
    ? `tmap://route?goalname=${encodedTitle}&goalx=${lng}&goaly=${lat}`
    : `tmap://search?name=${encodedTitle}`

  const googleHref = coords
    ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
    : `https://www.google.com/maps/search/?api=1&query=${encodedTitle}`

  return [
    { id: 'kakao', label: '카카오맵', href: kakaoHref, external: true },
    { id: 'naver', label: '네이버지도', href: naverHref, external: true },
    { id: 'tmap', label: '티맵', href: tmapHref, note: '모바일 앱 전용', external: false },
    { id: 'google', label: '구글지도', href: googleHref, external: true },
  ]
}

/**
 * 🧭 원터치 길찾기 — 장소명·좌표·주소를 지도 앱 4종의 길찾기(도착지 지정)로 바로 넘긴다.
 * · 카카오맵: https://map.kakao.com/link/to/이름,위도,경도 (공식 길찾기 바로가기)
 * · 네이버지도: https://map.naver.com/p/directions/-/경도,위도,이름,,/-/car (도착지만 지정, 출발은 현재 위치)
 * · 티맵: tmap://route?goalname=이름&goalx=경도&goaly=위도 (모바일 앱 딥링크)
 * · 구글지도: https://www.google.com/maps/dir/?api=1&destination=위도,경도
 * 좌표가 없으면 모두 장소명(+지역) 검색으로 연다.
 */
export function buildNaviChoices(place: MapTarget): MapChoice[] {
  const title = place.title.trim() || '장소'
  const regionRaw = (place.region ?? '').trim()
  const region = inferRegionFromAddress(regionRaw) || regionRaw
  const encodedTitle = encodeURIComponent(title)
  const encodedTitleWithRegion = encodeURIComponent(region ? `${region} ${title}` : title)
  const coords = hasCoords(place)
  const lat = coords ? (place.lat as number) : 0
  const lng = coords ? (place.lng as number) : 0
  const latFixed = lat.toFixed(6)
  const lngFixed = lng.toFixed(6)
  const mapUrl = getPlaceMapUrl(place)

  const kakaoHref = coords
    ? `https://map.kakao.com/link/to/${encodedTitle},${latFixed},${lngFixed}`
    : mapUrl || `https://map.kakao.com/link/search/${encodedTitle}`

  const naverHref = coords
    ? `https://map.naver.com/p/directions/-/${lngFixed},${latFixed},${encodedTitle},,/-/car`
    : `https://map.naver.com/p/search/${encodedTitleWithRegion}`

  const tmapHref = coords
    ? `tmap://route?goalname=${encodedTitle}&goalx=${lngFixed}&goaly=${latFixed}`
    : `tmap://search?name=${encodedTitle}`

  const googleHref = coords
    ? `https://www.google.com/maps/dir/?api=1&destination=${latFixed},${lngFixed}`
    : `https://www.google.com/maps/search/?api=1&query=${encodedTitle}`

  return [
    { id: 'kakao', label: '카카오맵', href: kakaoHref, external: true },
    { id: 'naver', label: '네이버지도', href: naverHref, external: true },
    { id: 'tmap', label: '티맵', href: tmapHref, note: '모바일 앱 전용', external: false },
    { id: 'google', label: '구글지도', href: googleHref, external: true },
  ]
}
