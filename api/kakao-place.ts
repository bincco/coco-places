/**
 * 코코플레이스 — Vercel 서버리스 함수
 *
 *   GET /api/kakao-place?query=<장소명 또는 도로명·지번 주소>
 *   GET /api/kakao-place?mode=nearby&lat=<위도>&lng=<경도>   ← 내 위치 주변 찾기
 *
 * 통합 장소 검색:
 *   - 카카오 로컬 키워드 검색(주소·좌표·전화·카카오맵 링크)
 *   - 카카오 로컬 주소 검색(키워드 결과가 없거나 주소 형식 질의일 때)
 *   - 카카오(다음) 이미지 검색(대표 사진 후보)
 *   - (선택) 네이버 지역 검색·이미지 검색 (NAVER API HUB) — NAVER_CLIENT_ID·NAVER_CLIENT_SECRET 이
 *     모두 설정되어 있을 때만 호출하고, 실패하거나 느려도 카카오 결과만으로 200 을 반환합니다.
 * 브라우저에는 KAKAO_REST_API_KEY·NAVER_CLIENT_SECRET 이 노출되지 않습니다.
 *
 * 필요한 환경변수 (Vercel → Project Settings → Environment Variables):
 *   KAKAO_REST_API_KEY = 카카오 개발자 센터 > 내 애플리케이션 > 앱 키 > REST API 키
 *   NAVER_CLIENT_ID / NAVER_CLIENT_SECRET = 네이버 클라우드 플랫폼(NAVER API HUB) > Application > 인증 정보 (선택)
 *
 * 응답(성공 200):
 *   {
 *     query: string,
 *     places: [{ id, name, address, roadAddress, phone, placeUrl, homepageUrl?, lat, lng, category, region }],
 *     images: [{ imageUrl, thumbnailUrl, displaySitename }],
 *     imageError?: { error, message },
 *     naverError?: { error, message }
 *   }
 * 응답(실패): { error, message }
 *
 * 내 위치 주변 찾기(mode=nearby) — 같은 서버 함수 안에서 처리해 Vercel 함수 개수를 늘리지 않는다:
 *   - 카카오 로컬 카테고리 검색(음식점 FD6 · 카페 CE7 · 관광명소 AT4 · 문화시설 CT1)을
 *     (lng, lat) 기준 sort=distance 로 병렬 조회
 *   - 먼저 radius=100(100m), 중복 제거 후 총 결과가 3곳 미만이면 자동으로 radius=250(250m)으로 넓혀 재조회
 *   - 거리(distance, 미터 정수) 오름차순 상위 10곳
 * 응답(성공 200):
 *   { mode: 'nearby', center: { lat, lng }, radiusUsed: 100 | 250, places: [{ id, title, region, address, category, categoryGroup, lat, lng, map_url, distance, phone? }] }
 */

// @vercel/node·@types/node 패키지 없이도 tsc --noEmit 이 통과하도록
// Vercel Node 런타임이 넘겨주는 요청/응답의 최소 호환 타입만 직접 정의합니다.
interface ApiRequest {
  method?: string
  url?: string
}

interface ApiResponse {
  statusCode: number
  setHeader(name: string, value: string): unknown
  end(body?: string): unknown
}

interface KakaoLocalDocument {
  id?: string
  place_name?: string
  category_name?: string
  category_group_code?: string
  category_group_name?: string
  phone?: string
  address_name?: string
  road_address_name?: string
  x?: string
  y?: string
  place_url?: string
  /** 카카오 카테고리 검색이 x·y 기준 직선 거리(미터)를 문자열로 돌려준다 */
  distance?: string
}

interface KakaoAddressDocument {
  address_name?: string
  address_type?: string
  x?: string
  y?: string
  address?: {
    address_name?: string
  } | null
  road_address?: {
    address_name?: string
    building_name?: string
  } | null
}

interface KakaoImageDocument {
  image_url?: string
  thumbnail_url?: string
  display_sitename?: string
}

interface NaverLocalItem {
  title?: string
  link?: string
  category?: string
  description?: string
  telephone?: string
  address?: string
  roadAddress?: string
  mapx?: string
  mapy?: string
}

interface NaverImageItem {
  title?: string
  link?: string
  thumbnail?: string
}

interface KakaoPlaceResult {
  id: string
  name: string
  address: string
  roadAddress: string
  phone: string
  /** 지도 링크 (카카오맵 placeUrl 또는 좌표 기반 지도 링크) */
  placeUrl: string
  /** 네이버 지역 검색 link 에서 얻은 공식 홈페이지·인스타·블로그 주소 (지도 링크가 아닐 때만) */
  homepageUrl?: string
  lat: number
  lng: number
  category: string
  region: string
}

interface KakaoImageResult {
  imageUrl: string
  thumbnailUrl: string
  displaySitename: string
}

/** 내 위치 주변 찾기 결과 (거리 오름차순) */
interface NearbyPlaceResult {
  id: string
  title: string
  region: string
  /** 도로명 주소(없으면 지번 주소) */
  address: string
  /** 카카오 카테고리 전체 경로 (예: '음식점 > 한식 > 국밥') */
  category: string
  /** 짧은 카테고리 이름 (음식점 · 카페 · 관광명소 · 문화시설) */
  categoryGroup: string
  lat: number
  lng: number
  map_url: string
  /** 현재 위치에서 직선 거리(미터 정수) */
  distance: number
  phone?: string
}

type NearbyRadius = 100 | 250

const LOCAL_KEYWORD_URL = 'https://dapi.kakao.com/v2/local/search/keyword.json'
const LOCAL_CATEGORY_URL = 'https://dapi.kakao.com/v2/local/search/category.json'
const LOCAL_ADDRESS_URL = 'https://dapi.kakao.com/v2/local/search/address.json'
const IMAGE_SEARCH_URL = 'https://dapi.kakao.com/v2/search/image'
const NAVER_LOCAL_URL = 'https://naverapihub.apigw.ntruss.com/search/v1/local'
const NAVER_IMAGE_URL = 'https://naverapihub.apigw.ntruss.com/search/v1/image'
const UPSTREAM_TIMEOUT_MS = 9000
const NAVER_TIMEOUT_MS = 6000
const PLACE_RESULT_SIZE = 5
const IMAGE_RESULT_SIZE = 6
const NAVER_PLACE_RESULT_SIZE = 5
const NAVER_IMAGE_RESULT_SIZE = 6
const NEARBY_FIRST_RADIUS: NearbyRadius = 100
const NEARBY_WIDE_RADIUS: NearbyRadius = 250
/** 첫 반경(100m) 결과가 이 수보다 적으면 250m 로 넓혀 다시 찾는다 */
const NEARBY_MIN_RESULTS = 3
const NEARBY_RESULT_LIMIT = 10
/** 카카오 카테고리 검색 1회 최대 15건 — 카테고리마다 넉넉히 받아 합친 뒤 거리순으로 자른다 */
const NEARBY_CATEGORY_SIZE = 10
const NEARBY_CATEGORIES: { code: string; label: string }[] = [
  { code: 'FD6', label: '음식점' },
  { code: 'CE7', label: '카페' },
  { code: 'AT4', label: '관광명소' },
  { code: 'CT1', label: '문화시설' },
]

class UpstreamError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'UpstreamError'
    this.status = status
  }
}

function readEnv(name: string): string {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  return (proc?.env?.[name] ?? '').trim()
}

function sendJson(res: ApiResponse, status: number, body: unknown): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

function clientStatusForUpstream(status: number): number {
  if (status === 400) return 400
  if (status === 429) return 429
  if (status === 504) return 504
  return 502
}

function errorCodeForUpstream(status: number): string {
  if (status === 400) return 'KAKAO_BAD_REQUEST'
  if (status === 401 || status === 403) return 'KAKAO_AUTH_FAILED'
  if (status === 429) return 'KAKAO_RATE_LIMITED'
  if (status === 504) return 'KAKAO_TIMEOUT'
  return 'KAKAO_UPSTREAM_ERROR'
}

function describeUpstreamError(status: number): string {
  if (status === 400) return '카카오 검색 요청이 올바르지 않아요. 검색어를 바꿔 다시 시도해 주세요.'
  if (status === 401 || status === 403)
    return '카카오 REST API 키가 올바르지 않거나 권한이 없어요. Vercel 환경변수 KAKAO_REST_API_KEY 를 확인해 주세요.'
  if (status === 429) return '카카오 API 호출 한도를 넘었어요. 잠시 뒤 다시 시도해 주세요.'
  if (status === 504) return '카카오 API 응답이 느려 시간이 초과됐어요. 잠시 뒤 다시 시도해 주세요.'
  return '카카오 검색 API 호출에 실패했어요. 잠시 뒤 다시 시도해 주세요.'
}

function extractDocuments<T>(payload: unknown): T[] {
  if (!payload || typeof payload !== 'object') return []
  const docs = (payload as { documents?: unknown }).documents
  return Array.isArray(docs) ? (docs as T[]) : []
}

function extractItems<T>(payload: unknown): T[] {
  if (!payload || typeof payload !== 'object') return []
  const items = (payload as { items?: unknown }).items
  return Array.isArray(items) ? (items as T[]) : []
}

function pickUpstreamErrorMessage(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return ''
  const record = payload as { message?: unknown; errorMessage?: unknown; error_description?: unknown }
  for (const key of ['message', 'errorMessage', 'error_description'] as const) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

async function fetchUpstream(
  url: string,
  headers: Record<string, string>,
  timeoutMs = UPSTREAM_TIMEOUT_MS,
): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { ...headers, Accept: 'application/json' },
      signal: controller.signal,
    })
    const text = await res.text()
    let payload: unknown = null
    try {
      payload = text ? JSON.parse(text) : null
    } catch {
      payload = null
    }
    if (!res.ok) {
      const detail = pickUpstreamErrorMessage(payload)
      throw new UpstreamError(res.status, detail || `Upstream API ${res.status}`)
    }
    return payload
  } catch (err) {
    if (err instanceof UpstreamError) throw err
    if (err instanceof Error && err.name === 'AbortError') {
      throw new UpstreamError(504, 'timeout')
    }
    throw new UpstreamError(502, err instanceof Error ? err.message : 'network error')
  } finally {
    clearTimeout(timer)
  }
}

/** 주소에서 짧은 지역명을 추론합니다. 예) '경북 성주군 성주읍 …' → '성주', '대구광역시 수성구 …' → '대구 수성구' */
function inferRegionFromAddress(address: string): string {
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

/** 도로명·지번처럼 숫자가 들어간 주소 형식의 검색어인지 판단합니다. 예) '성주순환로1길 8-3', '성산리 123-4' */
function looksLikeAddressQuery(query: string): boolean {
  const q = query.trim()
  if (!q || !/\d/.test(q)) return false
  if (/[가-힣A-Za-z](?:로|길)\s*\d+(?:-\d+)?/.test(q)) return true
  if (/(?:동|읍|면|리|가)\s*\d+(?:-\d+)?(?:\s|$)/.test(q)) return true
  if (/\d+\s*번지/.test(q)) return true
  if (/^\d{5}$/.test(q)) return true
  if (/^\d{1,4}-\d{1,4}$/.test(q)) return true
  return false
}

function mapLinkFor(name: string, lat: number, lng: number): string {
  return `https://map.kakao.com/link/map/${encodeURIComponent(name)},${lat},${lng}`
}

function toPlaceResult(doc: KakaoLocalDocument): KakaoPlaceResult | null {
  const name = (doc.place_name ?? '').trim()
  const rawX = String(doc.x ?? '').trim()
  const rawY = String(doc.y ?? '').trim()
  const lat = Number(rawY)
  const lng = Number(rawX)
  if (!name || !rawX || !rawY || !Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  const address = (doc.address_name ?? '').trim()
  const roadAddress = (doc.road_address_name ?? '').trim()
  const placeUrl = (doc.place_url ?? '').trim() || mapLinkFor(name, lat, lng)
  return {
    id: String(doc.id ?? '').trim() || placeUrl || `${name}-${lat}-${lng}`,
    name,
    address,
    roadAddress,
    phone: (doc.phone ?? '').trim(),
    placeUrl,
    lat,
    lng,
    category: (doc.category_name ?? '').trim(),
    region: inferRegionFromAddress(roadAddress || address),
  }
}

/** 카카오 주소 검색 문서를 장소 후보로 바꿉니다. (주소 검색 결과에는 장소명이 없어 건물명·주소로 이름을 정하고 지도 링크를 생성) */
function toAddressPlaceResult(doc: KakaoAddressDocument, query: string): KakaoPlaceResult | null {
  const rawX = String(doc.x ?? '').trim()
  const rawY = String(doc.y ?? '').trim()
  const lat = Number(rawY)
  const lng = Number(rawX)
  if (!rawX || !rawY || !Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  const roadAddress = (doc.road_address?.address_name ?? '').trim()
  const address = (doc.address?.address_name ?? doc.address_name ?? '').trim()
  const buildingName = (doc.road_address?.building_name ?? '').trim()
  const name = buildingName || roadAddress || address || query.trim()
  if (!name) return null
  return {
    id: `addr-${roadAddress || address || `${lat},${lng}`}`,
    name,
    address,
    roadAddress,
    phone: '',
    placeUrl: mapLinkFor(name, lat, lng),
    lat,
    lng,
    category: '',
    region: inferRegionFromAddress(roadAddress || address),
  }
}

function preferHttps(url: string): string {
  return url.replace(/^http:\/\//i, 'https://')
}

/** http/https URL 인지 판별합니다. */
function isHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

/** 단순 지도 링크(카카오맵·네이버지도·구글지도·naver.me 등)인지 판별합니다. */
function isMapHostUrl(raw: string): boolean {
  const url = (raw ?? '').trim()
  if (!url) return false
  let host = ''
  let path = ''
  try {
    const parsed = new URL(url)
    host = parsed.hostname.toLowerCase()
    path = parsed.pathname.toLowerCase()
  } catch {
    return false
  }
  if (host === 'map.kakao.com' || host.endsWith('.map.kakao.com')) return true
  if (host === 'place.map.kakao.com' || host.endsWith('.place.map.kakao.com')) return true
  if (host === 'map.naver.com' || host.endsWith('.map.naver.com')) return true
  if (host === 'naver.me') return true
  if (host === 'maps.app.goo.gl' || host.endsWith('.maps.app.goo.gl')) return true
  if (/(^|\.)google\.[a-z.]+$/.test(host) && path.startsWith('/maps')) return true
  return false
}

/** 네이버 지역 검색 link 중 공식 홈페이지·SNS·블로그로 쓸 수 있는 주소만 골라 https 로 맞춥니다. */
function homepageUrlFromNaverLink(raw: string): string {
  const url = raw.trim()
  if (!url || !isHttpUrl(url)) return ''
  if (isMapHostUrl(url)) return ''
  return preferHttps(url)
}

function toImageResult(doc: KakaoImageDocument): KakaoImageResult | null {
  const rawImageUrl = (doc.image_url ?? '').trim()
  if (!rawImageUrl) return null
  const rawThumbnail = (doc.thumbnail_url ?? '').trim() || rawImageUrl
  return {
    imageUrl: preferHttps(rawImageUrl),
    thumbnailUrl: preferHttps(rawThumbnail),
    displaySitename: (doc.display_sitename ?? '').trim(),
  }
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&amp;/gi, '&')
}

/** 네이버 검색 결과 제목에서 <b> 같은 HTML 태그와 엔티티를 제거합니다. */
function stripHtmlTags(text: string): string {
  return decodeHtmlEntities(text.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim()
}

/** 네이버 지역 검색의 mapx(경도)·mapy(위도)는 WGS84 * 1e7 문자열입니다. 범위 밖이면 null 로 무시합니다. */
function parseNaverCoordinate(raw: string | undefined, kind: 'lat' | 'lng'): number | null {
  const text = String(raw ?? '').trim()
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return null
  const value = Number(text)
  if (!Number.isFinite(value) || value === 0) return null
  const scaled = value / 1e7
  const limit = kind === 'lat' ? 90 : 180
  if (!Number.isFinite(scaled) || scaled < -limit || scaled > limit) return null
  if (Math.abs(scaled) < 1e-9) return null
  return Math.round(scaled * 1e7) / 1e7
}

function toNaverLocalResult(item: NaverLocalItem): KakaoPlaceResult | null {
  const name = stripHtmlTags(String(item.title ?? ''))
  if (!name) return null
  const lat = parseNaverCoordinate(item.mapy, 'lat')
  const lng = parseNaverCoordinate(item.mapx, 'lng')
  if (lat === null || lng === null) return null
  const address = String(item.address ?? '').trim()
  const roadAddress = String(item.roadAddress ?? '').trim()
  const link = String(item.link ?? '').trim()
  const linkUrl = link && isHttpUrl(link) ? preferHttps(link) : ''
  const homepageUrl = homepageUrlFromNaverLink(link)
  // link 가 지도 링크면 지도 링크로, 홈페이지·SNS 주소면 homepageUrl 로 담고 지도 링크는 좌표로 만듭니다.
  const placeUrl = isMapHostUrl(linkUrl) ? linkUrl : mapLinkFor(name, lat, lng)
  return {
    id: `naver-${normalizeText(name)}-${lat.toFixed(5)}-${lng.toFixed(5)}`,
    name,
    address,
    roadAddress,
    phone: String(item.telephone ?? '').trim(),
    placeUrl,
    ...(homepageUrl ? { homepageUrl } : {}),
    lat,
    lng,
    category: String(item.category ?? '').trim(),
    region: inferRegionFromAddress(roadAddress || address),
  }
}

function toNaverImageResult(item: NaverImageItem): KakaoImageResult | null {
  const imageUrl = preferHttps(String(item.link ?? '').trim())
  if (!imageUrl) return null
  const thumbnailUrl = preferHttps(String(item.thumbnail ?? '').trim()) || imageUrl
  return {
    imageUrl,
    thumbnailUrl,
    displaySitename: '네이버',
  }
}

function normalizeText(text: string): string {
  return text.toLowerCase().replace(/[\s\-·,.'"()[\]]+/g, '')
}

function digitsOnly(text: string): string {
  return text.replace(/\D+/g, '')
}

/** 같은 장소인지(주소·좌표·전화·이름) 비교해 중복 후보를 걸러냅니다. */
function isSamePlace(a: KakaoPlaceResult, b: KakaoPlaceResult): boolean {
  const aRoad = normalizeText(a.roadAddress)
  const bRoad = normalizeText(b.roadAddress)
  if (aRoad && aRoad === bRoad) return true
  const aAddress = normalizeText(a.address)
  const bAddress = normalizeText(b.address)
  if (aAddress && aAddress === bAddress) return true
  const aPhone = digitsOnly(a.phone)
  const bPhone = digitsOnly(b.phone)
  if (aPhone && aPhone === bPhone) return true
  const close = Math.abs(a.lat - b.lat) < 0.002 && Math.abs(a.lng - b.lng) < 0.002
  if (close && normalizeText(a.name) === normalizeText(b.name)) return true
  return false
}

function dedupePlaces(places: KakaoPlaceResult[]): KakaoPlaceResult[] {
  const result: KakaoPlaceResult[] = []
  for (const place of places) {
    if (!result.some((existing) => isSamePlace(existing, place))) result.push(place)
  }
  return result
}

function dedupeImages(images: KakaoImageResult[]): KakaoImageResult[] {
  const seen = new Set<string>()
  const result: KakaoImageResult[] = []
  for (const image of images) {
    if (seen.has(image.imageUrl) || seen.has(image.thumbnailUrl)) continue
    seen.add(image.imageUrl)
    seen.add(image.thumbnailUrl)
    result.push(image)
  }
  return result
}

/** 두 좌표 사이의 대원 거리(미터) — 카카오 distance 가 비었을 때의 보정용 */
function haversineMeters(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(bLat - aLat)
  const dLng = toRad(bLng - aLng)
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2)
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

function toNearbyPlaceResult(doc: KakaoLocalDocument, lat: number, lng: number, groupLabel: string): NearbyPlaceResult | null {
  const name = (doc.place_name ?? '').trim()
  const rawX = String(doc.x ?? '').trim()
  const rawY = String(doc.y ?? '').trim()
  const placeLat = Number(rawY)
  const placeLng = Number(rawX)
  if (!name || !rawX || !rawY || !Number.isFinite(placeLat) || !Number.isFinite(placeLng)) return null
  if (placeLat < -90 || placeLat > 90 || placeLng < -180 || placeLng > 180) return null
  const address = (doc.road_address_name ?? '').trim() || (doc.address_name ?? '').trim()
  const rawDistance = Number(doc.distance)
  const distance =
    Number.isFinite(rawDistance) && rawDistance >= 0
      ? Math.round(rawDistance)
      : Math.round(haversineMeters(lat, lng, placeLat, placeLng))
  const phone = (doc.phone ?? '').trim()
  return {
    id: String(doc.id ?? '').trim() || `${name}-${placeLat}-${placeLng}`,
    title: name,
    region: inferRegionFromAddress(address),
    address,
    category: (doc.category_name ?? '').trim(),
    categoryGroup: (doc.category_group_name ?? '').trim() || groupLabel,
    lat: placeLat,
    lng: placeLng,
    map_url: (doc.place_url ?? '').trim() || mapLinkFor(name, placeLat, placeLng),
    distance,
    ...(phone ? { phone } : {}),
  }
}

/** 같은 장소(카카오 장소 id 또는 이름+좌표) 중복을 걸러냅니다 */
function dedupeNearbyPlaces(places: NearbyPlaceResult[]): NearbyPlaceResult[] {
  const seenIds = new Set<string>()
  const seenKeys = new Set<string>()
  const result: NearbyPlaceResult[] = []
  for (const place of places) {
    const key = `${normalizeText(place.title)}|${place.lat.toFixed(4)}|${place.lng.toFixed(4)}`
    if (seenIds.has(place.id) || seenKeys.has(key)) continue
    seenIds.add(place.id)
    seenKeys.add(key)
    result.push(place)
  }
  return result
}

function nearbyCategoryUrl(code: string, lat: number, lng: number, radius: NearbyRadius): string {
  return `${LOCAL_CATEGORY_URL}?category_group_code=${encodeURIComponent(code)}&x=${lng}&y=${lat}&radius=${radius}&sort=distance&size=${NEARBY_CATEGORY_SIZE}`
}

/** 한 반경(100m 또는 250m)에서 음식점·카페·관광명소·문화시설을 병렬 조회해 합칩니다. */
async function fetchNearbyAtRadius(
  apiKey: string,
  lat: number,
  lng: number,
  radius: NearbyRadius,
): Promise<{ places: NearbyPlaceResult[]; succeeded: number; firstError: unknown }> {
  const headers = { Authorization: `KakaoAK ${apiKey}` }
  const settled = await Promise.allSettled(
    NEARBY_CATEGORIES.map((category) => fetchUpstream(nearbyCategoryUrl(category.code, lat, lng, radius), headers)),
  )
  const places: NearbyPlaceResult[] = []
  let succeeded = 0
  let firstError: unknown = null
  settled.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      succeeded += 1
      const label = NEARBY_CATEGORIES[index].label
      for (const doc of extractDocuments<KakaoLocalDocument>(result.value)) {
        const place = toNearbyPlaceResult(doc, lat, lng, label)
        if (place) places.push(place)
      }
    } else if (firstError === null) {
      firstError = result.reason
    }
  })
  return { places, succeeded, firstError }
}

/**
 * GET ?mode=nearby&lat=…&lng=… — 내 위치 주변 찾기.
 * radius=100 으로 먼저 찾고, 중복 제거 후 3곳 미만이면 radius=250 으로 넓혀 재조회한다.
 */
async function handleNearbyRequest(res: ApiResponse, latRaw: string, lngRaw: string): Promise<void> {
  const lat = Number(latRaw)
  const lng = Number(lngRaw)
  if (
    !latRaw ||
    !lngRaw ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    sendJson(res, 400, {
      error: 'INVALID_COORDINATES',
      message: '현재 위치 좌표(lat·lng)가 올바르지 않아요. 위치를 다시 확인해 주세요.',
    })
    return
  }

  const apiKey = readEnv('KAKAO_REST_API_KEY')
  if (!apiKey) {
    sendJson(res, 500, {
      error: 'KAKAO_REST_API_KEY_MISSING',
      message:
        '카카오 REST API 키가 Vercel 환경변수 KAKAO_REST_API_KEY 에 설정되어 있지 않아요. Vercel 프로젝트 Settings → Environment Variables 에 키를 추가하고 Redeploy 해 주세요.',
    })
    return
  }

  const narrow = await fetchNearbyAtRadius(apiKey, lat, lng, NEARBY_FIRST_RADIUS)
  if (narrow.succeeded === 0) {
    const reason = narrow.firstError
    const upstreamStatus = reason instanceof UpstreamError ? reason.status : 502
    sendJson(res, clientStatusForUpstream(upstreamStatus), {
      error: errorCodeForUpstream(upstreamStatus),
      message: describeUpstreamError(upstreamStatus),
    })
    return
  }

  let radiusUsed: NearbyRadius = NEARBY_FIRST_RADIUS
  let candidates = dedupeNearbyPlaces(narrow.places)
  // 100m 안 결과가 3곳 미만이면 250m 로 넓혀 다시 찾는다 (넓힌 조회가 실패하면 100m 결과를 그대로 쓴다)
  if (candidates.length < NEARBY_MIN_RESULTS) {
    const wide = await fetchNearbyAtRadius(apiKey, lat, lng, NEARBY_WIDE_RADIUS)
    if (wide.succeeded > 0) {
      radiusUsed = NEARBY_WIDE_RADIUS
      candidates = dedupeNearbyPlaces([...narrow.places, ...wide.places])
    }
  }

  const places = candidates
    .sort((a, b) => a.distance - b.distance || a.title.localeCompare(b.title))
    .slice(0, NEARBY_RESULT_LIMIT)

  sendJson(res, 200, {
    mode: 'nearby',
    center: { lat, lng },
    radiusUsed,
    places,
  })
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const method = (req.method ?? 'GET').toUpperCase()
  if (method !== 'GET') {
    res.setHeader('Allow', 'GET')
    sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'GET 요청만 지원해요.' })
    return
  }

  let query = ''
  let mode = ''
  let latRaw = ''
  let lngRaw = ''
  try {
    const url = new URL(req.url ?? '/', 'http://localhost')
    query = (url.searchParams.get('query') ?? '').replace(/\s+/g, ' ').trim()
    mode = (url.searchParams.get('mode') ?? '').trim().toLowerCase()
    latRaw = (url.searchParams.get('lat') ?? '').trim()
    lngRaw = (url.searchParams.get('lng') ?? '').trim()
  } catch {
    query = ''
  }
  // mode=nearby 이거나, query 없이 좌표(lat·lng)만 넘어온 경우 → 내 위치 주변 찾기
  if (mode === 'nearby' || (mode === '' && !query && (latRaw !== '' || lngRaw !== ''))) {
    await handleNearbyRequest(res, latRaw, lngRaw)
    return
  }
  if (!query) {
    sendJson(res, 400, { error: 'QUERY_REQUIRED', message: '검색할 장소명이나 주소(query)를 입력해 주세요.' })
    return
  }
  if (query.length > 120) query = query.slice(0, 120)

  const apiKey = readEnv('KAKAO_REST_API_KEY')
  if (!apiKey) {
    sendJson(res, 500, {
      error: 'KAKAO_REST_API_KEY_MISSING',
      message:
        '카카오 REST API 키가 Vercel 환경변수 KAKAO_REST_API_KEY 에 설정되어 있지 않아요. Vercel 프로젝트 Settings → Environment Variables 에 키를 추가하고 Redeploy 해 주세요.',
    })
    return
  }

  const naverClientId = readEnv('NAVER_CLIENT_ID')
  const naverClientSecret = readEnv('NAVER_CLIENT_SECRET')
  const useNaver = Boolean(naverClientId && naverClientSecret)
  const naverHeaders: Record<string, string> = {
    'X-NCP-APIGW-API-KEY-ID': naverClientId,
    'X-NCP-APIGW-API-KEY': naverClientSecret,
  }

  const encodedQuery = encodeURIComponent(query)
  const localUrl = `${LOCAL_KEYWORD_URL}?query=${encodedQuery}&size=${PLACE_RESULT_SIZE}`
  const addressUrl = `${LOCAL_ADDRESS_URL}?query=${encodedQuery}&size=${PLACE_RESULT_SIZE}`
  const imageUrl = `${IMAGE_SEARCH_URL}?query=${encodedQuery}&size=${IMAGE_RESULT_SIZE}`
  const naverLocalUrl = `${NAVER_LOCAL_URL}?query=${encodedQuery}&display=${NAVER_PLACE_RESULT_SIZE}`
  const naverImageUrl = `${NAVER_IMAGE_URL}?query=${encodedQuery}&display=${NAVER_IMAGE_RESULT_SIZE}&sort=sim`
  const kakaoHeaders = { Authorization: `KakaoAK ${apiKey}` }

  const addressLike = looksLikeAddressQuery(query)
  const shouldCallAddressUpfront = addressLike

  const [localSettled, imageSettled, addressSettled, naverLocalSettled, naverImageSettled] = await Promise.allSettled([
    fetchUpstream(localUrl, kakaoHeaders),
    fetchUpstream(imageUrl, kakaoHeaders),
    shouldCallAddressUpfront ? fetchUpstream(addressUrl, kakaoHeaders) : Promise.resolve(null),
    useNaver ? fetchUpstream(naverLocalUrl, naverHeaders, NAVER_TIMEOUT_MS) : Promise.resolve(null),
    useNaver ? fetchUpstream(naverImageUrl, naverHeaders, NAVER_TIMEOUT_MS) : Promise.resolve(null),
  ])

  if (localSettled.status === 'rejected') {
    const reason = localSettled.reason
    const upstreamStatus = reason instanceof UpstreamError ? reason.status : 502
    sendJson(res, clientStatusForUpstream(upstreamStatus), {
      error: errorCodeForUpstream(upstreamStatus),
      message: describeUpstreamError(upstreamStatus),
    })
    return
  }

  const keywordPlaces = extractDocuments<KakaoLocalDocument>(localSettled.value)
    .map(toPlaceResult)
    .filter((place): place is KakaoPlaceResult => place !== null)

  let addressPlaces: KakaoPlaceResult[] = []
  if (shouldCallAddressUpfront) {
    if (addressSettled.status === 'fulfilled') {
      addressPlaces = extractDocuments<KakaoAddressDocument>(addressSettled.value)
        .map((doc) => toAddressPlaceResult(doc, query))
        .filter((place): place is KakaoPlaceResult => place !== null)
    }
  } else if (keywordPlaces.length === 0) {
    // 키워드 검색 결과가 없을 때만 주소 검색을 한 번 더 시도합니다.
    try {
      const payload = await fetchUpstream(addressUrl, kakaoHeaders)
      addressPlaces = extractDocuments<KakaoAddressDocument>(payload)
        .map((doc) => toAddressPlaceResult(doc, query))
        .filter((place): place is KakaoPlaceResult => place !== null)
    } catch {
      addressPlaces = []
    }
  }

  // 주소 형식 질의면 주소 검색 결과를 먼저 보여 주고, 나머지는 중복을 걸러 합칩니다.
  const orderedKakaoPlaces = addressLike ? [...addressPlaces, ...keywordPlaces] : [...keywordPlaces, ...addressPlaces]
  const places = dedupePlaces(orderedKakaoPlaces)

  const naverErrorParts: string[] = []
  if (useNaver && naverLocalSettled.status === 'fulfilled') {
    const naverPlaces = extractItems<NaverLocalItem>(naverLocalSettled.value)
      .map(toNaverLocalResult)
      .filter((place): place is KakaoPlaceResult => place !== null)
    for (const place of naverPlaces) {
      const matched = places.find((existing) => isSamePlace(existing, place))
      if (matched) {
        // 카카오 결과에 비어 있던 홈페이지·전화번호를 네이버 결과로 보완합니다.
        if (!matched.homepageUrl && place.homepageUrl && matched.placeUrl !== place.homepageUrl) {
          matched.homepageUrl = place.homepageUrl
        }
        if (!matched.phone && place.phone) matched.phone = place.phone
        continue
      }
      places.push(place)
    }
  } else if (useNaver) {
    naverErrorParts.push('지역 검색')
  }

  let images: KakaoImageResult[] = []
  let imageError: { error: string; message: string } | undefined
  if (imageSettled.status === 'fulfilled') {
    images = extractDocuments<KakaoImageDocument>(imageSettled.value)
      .map(toImageResult)
      .filter((image): image is KakaoImageResult => image !== null)
  } else {
    const reason = imageSettled.reason
    const upstreamStatus = reason instanceof UpstreamError ? reason.status : 502
    imageError = {
      error: errorCodeForUpstream(upstreamStatus),
      message: describeUpstreamError(upstreamStatus),
    }
  }

  if (useNaver) {
    if (naverImageSettled.status === 'fulfilled') {
      const naverImages = extractItems<NaverImageItem>(naverImageSettled.value)
        .map(toNaverImageResult)
        .filter((image): image is KakaoImageResult => image !== null)
      images = [...images, ...naverImages]
    } else {
      naverErrorParts.push('사진 검색')
    }
  }
  images = dedupeImages(images)

  let naverError: { error: string; message: string } | undefined
  if (naverErrorParts.length > 0) {
    naverError = {
      error: 'NAVER_UPSTREAM_ERROR',
      message: `네이버 ${naverErrorParts.join('·')}이 응답하지 않아 카카오 검색 결과만 보여 드려요.`,
    }
  }

  sendJson(res, 200, {
    query,
    places,
    images,
    ...(imageError ? { imageError } : {}),
    ...(naverError ? { naverError } : {}),
  })
}
