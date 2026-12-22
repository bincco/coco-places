import type { Place } from '../types'
import { newPlaceId } from './storage'
import { normalizeTags } from './tags'
import { inferRegionFromAddress } from './kakao'

/**
 * 코코플레이스 — 장소 하나 공유 카드 (`?share=...`)
 *
 * 공개 정보(이름·지역·카테고리·태그·한 줄 요약·링크·좌표·공개 이미지 주소)만 담아
 * URL-safe base64 JSON 으로 링크에 싣는다. 개인 메모·방문 기록·방문 사진(data URL)은 넣지 않는다.
 */

export interface SharedPlace {
  title: string
  summary: string
  region: string
  category: string
  tags: string[]
  url: string
  map_url: string
  phone: string
  image_url: string
  lat: number | null
  lng: number | null
}

const SHARE_VERSION = 1
/** URL 이 길어지지 않게 공개 이미지·링크 주소는 짧은 http(s) 주소만 싣는다 */
const MAX_IMAGE_URL_LENGTH = 500
const MAX_URL_LENGTH = 500

function shortHttpUrl(value: unknown, maxLength: number): string {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw || raw.length > maxLength) return ''
  return /^https?:\/\//i.test(raw) ? raw : ''
}

function clampText(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
}

function finiteCoord(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null
}

/** 공유 이미지 — 짧은 http(s) 주소만. 같은 사이트의 상대 경로(/covers/...)는 절대 주소로 바꿔 싣는다 */
function shareImageUrl(value: unknown): string {
  let raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return ''
  if (raw.startsWith('/') && !raw.startsWith('//') && typeof window !== 'undefined' && window.location?.origin) {
    raw = window.location.origin + raw
  }
  return shortHttpUrl(raw, MAX_IMAGE_URL_LENGTH)
}

/** 내 장소 → 공유용 공개 정보 (개인 메모·방문 사진·방문 기록·공유방 정보는 뺀다) */
export function toSharedPlace(place: Place): SharedPlace {
  return {
    title: clampText(place.title, 120),
    summary: clampText(place.summary, 400),
    region: clampText(place.region, 160),
    category: clampText(place.category, 40),
    tags: normalizeTags(place.tags),
    url: shortHttpUrl(place.url, MAX_URL_LENGTH),
    map_url: shortHttpUrl(place.map_url, MAX_URL_LENGTH),
    phone: clampText(place.phone, 30),
    image_url: shareImageUrl(place.image_url),
    lat: finiteCoord(place.lat, -90, 90),
    lng: finiteCoord(place.lng, -180, 180),
  }
}

function utf8ToBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i])
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlToUtf8(token: string): string | null {
  try {
    const normalized = token.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/=]/g, '')
    if (!normalized) return null
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
    const binary = atob(padded)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
    return new TextDecoder().decode(bytes)
  } catch {
    return null
  }
}

/** 공유 정보 → URL-safe base64 토큰 (짧은 키로 JSON 크기를 줄인다) */
export function encodeShareToken(shared: SharedPlace): string {
  const payload: Record<string, unknown> = { v: SHARE_VERSION, t: shared.title }
  if (shared.summary) payload.s = shared.summary
  if (shared.region) payload.r = shared.region
  if (shared.category) payload.c = shared.category
  if (shared.tags.length > 0) payload.g = shared.tags
  if (shared.url) payload.u = shared.url
  if (shared.map_url) payload.m = shared.map_url
  if (shared.phone) payload.p = shared.phone
  if (shared.image_url) payload.i = shared.image_url
  if (shared.lat !== null && shared.lng !== null) {
    payload.la = Number(shared.lat.toFixed(6))
    payload.ln = Number(shared.lng.toFixed(6))
  }
  return utf8ToBase64Url(JSON.stringify(payload))
}

/** URL-safe base64 토큰 → 검증된 공유 정보. 깨졌거나 다른 버전이면 null */
export function decodeShareToken(token: string): SharedPlace | null {
  const raw = (token ?? '').trim()
  if (!raw || raw.length > 4000) return null
  const json = base64UrlToUtf8(raw)
  if (!json) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const p = parsed as Record<string, unknown>
  if (Number(p.v) !== SHARE_VERSION) return null
  const title = clampText(p.t, 120)
  if (!title) return null
  const lat = finiteCoord(p.la, -90, 90)
  const lng = finiteCoord(p.ln, -180, 180)
  return {
    title,
    summary: clampText(p.s, 400),
    region: clampText(p.r, 160),
    category: clampText(p.c, 40),
    tags: normalizeTags(p.g).slice(0, 8),
    url: shortHttpUrl(p.u, MAX_URL_LENGTH),
    map_url: shortHttpUrl(p.m, MAX_URL_LENGTH),
    phone: clampText(p.p, 30),
    image_url: shortHttpUrl(p.i, MAX_IMAGE_URL_LENGTH),
    lat: lat !== null && lng !== null ? lat : null,
    lng: lat !== null && lng !== null ? lng : null,
  }
}

/** 장소 하나를 공유하는 링크 — 항상 첫 화면(모아보기)으로 열린다 */
export function buildShareUrl(place: Place, origin?: string): string {
  const base =
    origin ??
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'https://coco-places.vercel.app')
  return `${base}/?share=${encodeShareToken(toSharedPlace(place))}`
}

/**
 * 주소창의 `?share=...` 를 읽고 share 파라미터만 지운다(나머지 쿼리·해시는 유지).
 * 링크가 깨졌거나 없으면 null.
 */
export function takeShareFromLocation(): SharedPlace | null {
  if (typeof window === 'undefined') return null
  const params = new URLSearchParams(window.location.search)
  const raw = params.get('share')
  if (!raw) return null
  params.delete('share')
  const search = params.toString()
  window.history.replaceState(
    window.history.state,
    '',
    window.location.pathname + (search ? `?${search}` : '') + window.location.hash,
  )
  return decodeShareToken(raw)
}

/** 공유 카드의 장소를 내 장소(가볼 곳)로 담을 때 새 Place 로 만든다 */
export function sharedToPlace(shared: SharedPlace, now: Date = new Date()): Place {
  const iso = now.toISOString()
  const rot = Math.round((Math.random() * 10 - 5) * 10) / 10
  return {
    id: newPlaceId(),
    title: shared.title,
    summary: shared.summary,
    region: shared.region,
    category: shared.category.trim() || '기타',
    status: 'wish',
    visited_at: null,
    memo: '',
    url: shared.url,
    map_url: shared.map_url,
    phone: shared.phone,
    image_url: shared.image_url,
    lat: shared.lat,
    lng: shared.lng,
    pin_rotation: rot,
    created_at: iso,
    updated_at: iso,
    revisit: false,
    tags: [...shared.tags],
    visit_logs: [],
  }
}

function normText(value: string): string {
  return value.replace(/\s+/g, '').toLowerCase()
}

function regionKey(region: string): string {
  const raw = region.trim()
  if (!raw) return ''
  return normText(inferRegionFromAddress(raw) || raw)
}

/** 이미 내 목록에 같은 장소가 있는지 (이름+지역, 또는 같은 지도 링크·같은 좌표) */
export function findDuplicatePlace(existing: Place[], shared: SharedPlace): Place | null {
  const titleKey = normText(shared.title)
  const sharedRegion = regionKey(shared.region)
  const sharedMap = shared.map_url.trim()
  for (const place of existing) {
    if (!place.room_id && titleKey && normText(place.title) === titleKey) {
      if (regionKey(place.region) === sharedRegion) return place
    }
    if (sharedMap && (place.map_url ?? '').trim() === sharedMap) return place
    if (
      shared.lat !== null &&
      shared.lng !== null &&
      typeof place.lat === 'number' &&
      typeof place.lng === 'number' &&
      Math.abs(place.lat - shared.lat) < 0.0002 &&
      Math.abs(place.lng - shared.lng) < 0.0002
    ) {
      return place
    }
  }
  return null
}

export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed'

/** navigator.share 가 되면 공유 시트를, 안 되면 클립보드 복사 → 그래도 안 되면 옛 복사 방식 */
export async function shareOrCopy(url: string, title?: string): Promise<ShareResult> {
  const nav = typeof navigator !== 'undefined' ? navigator : null
  if (nav && typeof nav.share === 'function') {
    try {
      await nav.share({
        title: title ? `${title} — 코코플레이스` : '코코플레이스',
        text: title ? `코코플레이스에서 공유한 장소: ${title}` : '코코플레이스에서 공유한 장소',
        url,
      })
      return 'shared'
    } catch (err) {
      const name = err && typeof err === 'object' ? (err as { name?: string }).name : ''
      if (name === 'AbortError') return 'cancelled'
      // NotAllowedError 등은 클립보드 복사로 이어서 시도한다
    }
  }
  try {
    if (nav?.clipboard && typeof nav.clipboard.writeText === 'function') {
      await nav.clipboard.writeText(url)
      return 'copied'
    }
  } catch {
    // 클립보드 권한이 없으면 아래 옛 방식으로
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = url
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.top = '0'
    ta.style.left = '-9999px'
    document.body.appendChild(ta)
    ta.select()
    const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false
    ta.remove()
    return ok ? 'copied' : 'failed'
  } catch {
    return 'failed'
  }
}

/** 글자(예: 나들이 코스 요약)를 클립보드로 복사한다 — navigator.clipboard → 옛 textarea 방식 폴백 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  const nav = typeof navigator !== 'undefined' ? navigator : null
  try {
    if (nav?.clipboard && typeof nav.clipboard.writeText === 'function') {
      await nav.clipboard.writeText(text)
      return true
    }
  } catch {
    // 클립보드 권한이 없으면 아래 옛 방식으로
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.top = '0'
    ta.style.left = '-9999px'
    document.body.appendChild(ta)
    ta.select()
    const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false
    ta.remove()
    return ok
  } catch {
    return false
  }
}

export type ShareTextResult = 'shared' | 'cancelled' | 'unsupported' | 'failed'

/** 글자 공유 — navigator.share 가 있으면 공유 시트, 없으면 'unsupported' */
export async function shareText(title: string, text: string): Promise<ShareTextResult> {
  const nav = typeof navigator !== 'undefined' ? navigator : null
  if (!nav || typeof nav.share !== 'function') return 'unsupported'
  try {
    await nav.share({ title, text })
    return 'shared'
  } catch (err) {
    const name = err && typeof err === 'object' ? (err as { name?: string }).name : ''
    if (name === 'AbortError') return 'cancelled'
    return 'failed'
  }
}
