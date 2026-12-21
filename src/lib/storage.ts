import { cloneStarterPlaces } from '../data/starterPlaces'
import type { ApiKeys, Place, ViewMode } from '../types'
import { normalizeTags } from './tags'
import { normalizeVisitLogs } from './visits'

export const PLACES_KEY = 'coco_place_v1'
export const API_KEYS_KEY = 'coco_place_api_keys_v1'
export const VIEW_MODE_KEY = 'coco_place_view_v1'
export const PENDING_JOIN_KEY = 'coco_place_pending_join_v1'

/** 초대 링크(?join=CODE)로 들어왔는데 아직 로그인 전일 때 코드를 기억해 둔다 */
export function loadPendingJoinCode(): string | null {
  const raw = safeGet(PENDING_JOIN_KEY)
  if (!raw) return null
  const code = raw.trim().toUpperCase()
  return code ? code : null
}

export function savePendingJoinCode(code: string): void {
  safeSet(PENDING_JOIN_KEY, code.trim().toUpperCase())
}

export function clearPendingJoinCode(): void {
  try {
    window.localStorage.removeItem(PENDING_JOIN_KEY)
  } catch {
    // 무시
  }
}

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function safeSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // 저장소 용량 초과(예: 큰 data URL 이미지) 등은 조용히 무시
  }
}

export function normalizePlace(raw: Partial<Place>): Place | null {
  if (!raw || typeof raw !== 'object') return null
  const title = String(raw.title ?? '').trim()
  if (!title) return null
  const lat = typeof raw.lat === 'number' && Number.isFinite(raw.lat) ? raw.lat : null
  const lng = typeof raw.lng === 'number' && Number.isFinite(raw.lng) ? raw.lng : null
  const rot = typeof raw.pin_rotation === 'number' && Number.isFinite(raw.pin_rotation) ? raw.pin_rotation : 0
  // 백업 파일 등 바깥에서 들어온 값도 문자열 타입만 받아 깨진 데이터가 저장되지 않게 한다
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `place-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  const createdAt =
    typeof raw.created_at === 'string' && raw.created_at.trim() ? raw.created_at : new Date().toISOString()
  const visitedAt =
    raw.status === 'visited'
      ? typeof raw.visited_at === 'string' && raw.visited_at.trim()
        ? raw.visited_at
        : new Date().toISOString()
      : null
  // 5대 기능 확장 필드 — 예전 데이터·백업 파일에 없어도 안전한 기본값으로 채운다
  // (visitLogs camelCase 는 바깥 백업·도구가 넘긴 값도 받아 준다)
  const rawVisitLogs =
    (raw as { visit_logs?: unknown; visitLogs?: unknown }).visit_logs ??
    (raw as { visitLogs?: unknown }).visitLogs
  const visitLogs = normalizeVisitLogs(rawVisitLogs)
  return {
    id,
    title,
    summary: typeof raw.summary === 'string' ? raw.summary : '',
    region: String(raw.region ?? '').trim(),
    category: String(raw.category ?? '').trim(),
    status: raw.status === 'visited' ? 'visited' : 'wish',
    visited_at: visitedAt,
    memo: typeof raw.memo === 'string' ? raw.memo : '',
    url: typeof raw.url === 'string' ? raw.url : '',
    map_url: String(raw.map_url ?? '').trim(),
    phone: String(raw.phone ?? '').trim(),
    image_url: typeof raw.image_url === 'string' ? raw.image_url : '',
    lat,
    lng,
    pin_rotation: Math.max(-5, Math.min(5, rot)),
    created_at: createdAt,
    updated_at: typeof raw.updated_at === 'string' && raw.updated_at.trim() ? raw.updated_at : undefined,
    room_id: typeof raw.room_id === 'string' ? raw.room_id : null,
    author_name: typeof raw.author_name === 'string' ? raw.author_name : null,
    user_id: typeof raw.user_id === 'string' ? raw.user_id : null,
    revisit: raw.revisit === true,
    tags: normalizeTags(raw.tags),
    visit_logs: visitLogs,
  }
}

export function loadPlaces(): Place[] {
  const raw = safeGet(PLACES_KEY)
  if (raw === null) {
    const starter = cloneStarterPlaces()
    savePlaces(starter)
    return starter
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) throw new Error('not an array')
    const list = parsed
      .map((item) => normalizePlace(item as Partial<Place>))
      .filter((p): p is Place => p !== null)
    return list
  } catch {
    const starter = cloneStarterPlaces()
    savePlaces(starter)
    return starter
  }
}

export function savePlaces(places: Place[]): void {
  safeSet(PLACES_KEY, JSON.stringify(places))
}

export function loadApiKeys(): ApiKeys {
  const raw = safeGet(API_KEYS_KEY)
  const fallback: ApiKeys = { provider: 'gemini', gemini: '', openai: '' }
  if (!raw) return fallback
  try {
    const parsed = JSON.parse(raw) as Partial<ApiKeys>
    return {
      provider: parsed.provider === 'openai' ? 'openai' : 'gemini',
      gemini: String(parsed.gemini ?? ''),
      openai: String(parsed.openai ?? ''),
    }
  } catch {
    return fallback
  }
}

export function saveApiKeys(keys: ApiKeys): void {
  safeSet(API_KEYS_KEY, JSON.stringify(keys))
}

/** 마지막으로 고른 모아보기 보기 방식. 저장값이 없거나 알 수 없으면 'card' */
export function loadViewMode(): ViewMode {
  const raw = safeGet(VIEW_MODE_KEY)
  if (raw === 'list' || raw === 'album' || raw === 'card') return raw
  return 'card'
}

export function saveViewMode(mode: ViewMode): void {
  safeSet(VIEW_MODE_KEY, mode)
}

export function newPlaceId(): string {
  const c = globalThis.crypto as Crypto | undefined
  if (c && typeof c.randomUUID === 'function') return `place-${c.randomUUID()}`
  return `place-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}
