/**
 * 통합 장소 검색(/api/kakao-place) 클라이언트 — 장소명·도로명·지번 주소로
 * 장소 후보(주소·좌표·전화·지도 링크)와 대표 사진 후보를 가져옵니다.
 * 실제 외부 API 호출은 Vercel 서버리스 함수 `/api/kakao-place`가 대신하며
 * (API 키는 서버 환경변수에만 있음), 이 파일은 그 함수를 호출하고 응답을 정리합니다.
 */

export interface KakaoPlace {
  id: string
  name: string
  address: string
  roadAddress: string
  phone: string
  placeUrl: string
  /** 네이버 지역 검색에서 얻은 공식 홈페이지·인스타·블로그 주소 (없을 수 있음) */
  homepageUrl?: string
  lat: number
  lng: number
  category: string
  /** 서버가 주소에서 추론한 짧은 지역명 (예: '성주', '대구 수성구') */
  region: string
}

export interface KakaoImage {
  imageUrl: string
  thumbnailUrl: string
  displaySitename: string
}

export interface KakaoPlaceSearchResult {
  query: string
  places: KakaoPlace[]
  images: KakaoImage[]
  imageError?: { error: string; message: string }
  naverError?: { error: string; message: string }
}

/** 📍 내 위치 주변 찾기 결과 한 곳 (거리 오름차순으로 내려온다) */
export interface NearbyPlace {
  id: string
  title: string
  /** 서버가 주소에서 추론한 짧은 지역명 (예: '성주') */
  region: string
  /** 도로명 주소(없으면 지번 주소) */
  address: string
  /** 카카오 카테고리 전체 경로 (예: '음식점 > 한식 > 국밥') */
  category: string
  /** 짧은 카테고리 이름 (음식점 · 카페 · 관광명소 · 문화시설) */
  categoryGroup: string
  lat: number
  lng: number
  mapUrl: string
  /** 현재 위치에서 직선 거리(미터 정수) */
  distance: number
  phone: string
}

export interface NearbyPlaceSearchResult {
  /** 실제 사용된 반경(m) — 100 또는 250 (100m 안 결과가 적어 넓혔을 때 250) */
  radiusUsed: number
  places: NearbyPlace[]
}

export class KakaoPlaceSearchError extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'KakaoPlaceSearchError'
    this.code = code
  }
}

export const KAKAO_PLACE_ENDPOINT = '/api/kakao-place'

/** 장소명(title)과 지역(region)을 카카오 검색어로 조합합니다. (지역명이 제목에 이미 있으면 중복해서 붙이지 않음) */
export function buildKakaoQuery(title: string, region: string): string {
  const t = title.trim()
  const r = region.trim()
  if (!t) return r
  if (!r) return t
  // region 에 상세 주소('경북 성주군 월항면 주산로 454')가 들어 있어도 검색어에는 짧은 지역명만 붙인다.
  const shortRegion = inferRegionFromAddress(r) || r
  return t.includes(r) || t.includes(shortRegion) ? t : `${shortRegion} ${t}`
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function preferHttps(url: string): string {
  if (typeof window !== 'undefined' && window.location.protocol === 'https:' && /^http:\/\//i.test(url)) {
    return url.replace(/^http:\/\//i, 'https://')
  }
  return url
}

function toKakaoPlace(raw: unknown): KakaoPlace | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const name = asString(o.name)
  const lat = Number(o.lat)
  const lng = Number(o.lng)
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) return null
  const address = asString(o.address)
  const roadAddress = asString(o.roadAddress)
  const region = asString(o.region) || inferRegionFromAddress(roadAddress || address)
  const homepageUrl = asString(o.homepageUrl)
  return {
    id: asString(o.id) || `${name}-${lat}-${lng}`,
    name,
    address,
    roadAddress,
    phone: asString(o.phone),
    placeUrl: asString(o.placeUrl),
    ...(homepageUrl ? { homepageUrl } : {}),
    lat,
    lng,
    category: asString(o.category),
    region,
  }
}

function toNearbyPlace(raw: unknown): NearbyPlace | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const title = asString(o.title) || asString(o.name)
  const lat = Number(o.lat)
  const lng = Number(o.lng)
  const distance = Number(o.distance)
  if (!title || !Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(distance)) return null
  const address = asString(o.address) || asString(o.roadAddress)
  const region = asString(o.region) || inferRegionFromAddress(address)
  return {
    id: asString(o.id) || `${title}-${lat}-${lng}`,
    title,
    region,
    address,
    category: asString(o.category),
    categoryGroup: asString(o.categoryGroup) || asString(o.categoryGroupName),
    lat,
    lng,
    mapUrl: asString(o.map_url) || asString(o.mapUrl) || asString(o.placeUrl),
    distance: Math.max(0, Math.round(distance)),
    phone: asString(o.phone),
  }
}

function toKakaoImage(raw: unknown): KakaoImage | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const imageUrl = asString(o.imageUrl)
  if (!imageUrl) return null
  const thumbnailUrl = asString(o.thumbnailUrl) || imageUrl
  return {
    imageUrl: preferHttps(imageUrl),
    thumbnailUrl: preferHttps(thumbnailUrl),
    displaySitename: asString(o.displaySitename),
  }
}

/** 주소에서 짧은 지역명을 추론합니다. 예) '경북 성주군 성주읍 …' → '성주', '대구광역시 수성구 …' → '대구 수성구' */
export function inferRegionFromAddress(address: string): string {
  const tokens = address.trim().split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return ''
  const first = tokens[0]
  const second = tokens[1] ?? ''
  const third = tokens[2] ?? ''
  if (/(특별시|광역시|특별자치시)$/.test(first) || /^(서울|부산|대구|인천|광주|대전|울산|세종)$/.test(first)) {
    const city = first.replace(/(특별시|광역시|특별자치시)$/, '')
    return /구$/.test(second) ? `${city} ${second}` : city
  }
  if (/(특별자치도|도)$/.test(first) || /^(경기|강원|충북|충남|전북|전남|경북|경남|제주)$/.test(first)) {
    if (/시$/.test(second) && /구$/.test(third)) return `${second.replace(/시$/, '')} ${third}`
    if (/(시|군)$/.test(second)) return second.replace(/(시|군)$/, '')
    return second || first.replace(/(특별자치도|도)$/, '')
  }
  if (/(시|군)$/.test(first)) return first.replace(/(시|군)$/, '')
  return first
}

/** 카카오 카테고리 문자열(예: '음식점 > 카페,디저트 > …')을 코코플레이스 카테고리 제안으로 바꿉니다. */
export function suggestCategoryFromKakao(category: string): string {
  const c = category.replace(/\s+/g, ' ').trim()
  if (!c) return ''
  if (/(카페|커피|디저트|베이커리|제과|제빵|빵집)/.test(c)) return '카페'
  if (/(숙박|호텔|모텔|펜션|리조트|게스트하우스|민박)/.test(c)) return '숙소'
  if (/(전시|미술관|박물관|문화|공연|극장|영화관|도서관|갤러리)/.test(c)) return '전시·문화'
  if (/(쇼핑|백화점|마트|시장|아울렛|면세점)/.test(c)) return '쇼핑'
  if (/(여행|관광|공원|명소|휴양림|해변|해수욕장|계곡|유적|사찰|사적지|등산|국립공원)/.test(c)) return '여행지'
  if (/(체험|학원|스포츠|레저|운동|수영장|볼링|방탈출|키즈|놀이)/.test(c)) return '체험'
  if (/(음식|한식|중식|일식|양식|분식|고기|구이|횟집|국밥|치킨|피자|식당|뷔페|주점|술집)/.test(c)) return '맛집'
  return ''
}

function errorMessageForCode(code: string, status: number): string {
  if (code === 'KAKAO_REST_API_KEY_MISSING')
    return '카카오 REST API 키가 Vercel 환경변수 KAKAO_REST_API_KEY 에 설정되어 있지 않아요. Vercel 환경변수에 키를 추가하고 Redeploy 해 주세요.'
  if (code === 'KAKAO_AUTH_FAILED')
    return '카카오 REST API 키가 올바르지 않거나 권한이 없어요. Vercel 환경변수 KAKAO_REST_API_KEY 를 확인해 주세요.'
  if (code === 'KAKAO_RATE_LIMITED') return '카카오 API 호출 한도를 넘었어요. 잠시 뒤 다시 시도해 주세요.'
  if (code === 'KAKAO_TIMEOUT') return '카카오 API 응답이 느려 시간이 초과됐어요. 잠시 뒤 다시 시도해 주세요.'
  return `카카오 검색 API가 오류(${status})를 돌려줬어요. 잠시 뒤 다시 시도해 주세요.`
}

/** `/api/kakao-place?…` 를 호출해 JSON 응답을 돌려줍니다. 실패는 KakaoPlaceSearchError 로 던집니다. */
async function fetchKakaoPlacePayload(queryString: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  let res: Response
  try {
    res = await fetch(`${KAKAO_PLACE_ENDPOINT}?${queryString}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new KakaoPlaceSearchError(
      'NETWORK_ERROR',
      '검색 서버에 연결하지 못했어요. 네트워크 상태를 확인하고 다시 시도해 주세요.',
    )
  }

  const text = await res.text().catch(() => '')
  let payload: Record<string, unknown> | null = null
  try {
    const parsed: unknown = text ? JSON.parse(text) : null
    payload = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    payload = null
  }

  if (!payload) {
    if (res.status === 404) {
      throw new KakaoPlaceSearchError(
        'ENDPOINT_NOT_FOUND',
        '검색 API(/api/kakao-place)를 찾지 못했어요. Vercel 배포가 끝난 뒤 사용할 수 있어요.',
      )
    }
    throw new KakaoPlaceSearchError(
      'NOT_JSON',
      '검색 API가 JSON이 아닌 응답을 보냈어요. Vercel 배포와 /api 라우팅(vercel.json)을 확인해 주세요.',
    )
  }

  if (!res.ok) {
    const code = asString(payload.error) || `HTTP_${res.status}`
    const message = asString(payload.message) || errorMessageForCode(code, res.status)
    throw new KakaoPlaceSearchError(code, message)
  }

  return payload
}

/** `/api/kakao-place?query=…` 를 호출해 장소 후보와 이미지 후보를 가져옵니다. */
export async function searchKakaoPlace(query: string, signal?: AbortSignal): Promise<KakaoPlaceSearchResult> {
  const q = query.trim()
  if (!q) throw new KakaoPlaceSearchError('QUERY_REQUIRED', '먼저 장소명이나 도로명·지번 주소를 입력해 주세요.')

  const payload = await fetchKakaoPlacePayload(`query=${encodeURIComponent(q)}`, signal)

  const rawPlaces = Array.isArray(payload.places) ? payload.places : []
  const rawImages = Array.isArray(payload.images) ? payload.images : []
  const rawImageError = payload.imageError
  const rawNaverError = payload.naverError

  const places = rawPlaces.map(toKakaoPlace).filter((place): place is KakaoPlace => place !== null)
  const images = rawImages.map(toKakaoImage).filter((image): image is KakaoImage => image !== null)

  let imageError: KakaoPlaceSearchResult['imageError']
  if (rawImageError && typeof rawImageError === 'object') {
    const ie = rawImageError as Record<string, unknown>
    imageError = {
      error: asString(ie.error) || 'IMAGE_SEARCH_FAILED',
      message: asString(ie.message) || '사진 검색에 실패했어요.',
    }
  }

  let naverError: KakaoPlaceSearchResult['naverError']
  if (rawNaverError && typeof rawNaverError === 'object') {
    const ne = rawNaverError as Record<string, unknown>
    naverError = {
      error: asString(ne.error) || 'NAVER_SEARCH_FAILED',
      message: asString(ne.message) || '네이버 검색 일부에 실패했어요.',
    }
  }

  return {
    query: asString(payload.query) || q,
    places,
    images,
    ...(imageError ? { imageError } : {}),
    ...(naverError ? { naverError } : {}),
  }
}

/**
 * `/api/kakao-place?mode=nearby&lat=…&lng=…` — 현재 위치 주변의 음식점·카페·관광명소·문화시설을
 * 거리순으로 가져옵니다. 서버가 100m → (결과가 3곳 미만이면) 250m 로 넓혀 찾고 radiusUsed 로 알려 줍니다.
 */
export async function searchNearbyKakaoPlace(
  lat: number,
  lng: number,
  signal?: AbortSignal,
): Promise<NearbyPlaceSearchResult> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new KakaoPlaceSearchError('INVALID_COORDINATES', '현재 위치를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.')
  }
  const payload = await fetchKakaoPlacePayload(
    `mode=nearby&lat=${encodeURIComponent(lat.toFixed(6))}&lng=${encodeURIComponent(lng.toFixed(6))}`,
    signal,
  )
  const rawPlaces = Array.isArray(payload.places) ? payload.places : []
  const places = rawPlaces.map(toNearbyPlace).filter((place): place is NearbyPlace => place !== null)
  const rawRadius = Number(payload.radiusUsed)
  const radiusUsed = Number.isFinite(rawRadius) && rawRadius > 0 ? rawRadius : 100
  return { radiusUsed, places }
}
