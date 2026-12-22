import { cloneStarterPlaces } from '../data/starterPlaces'
import type { ApiKeys, Place, ViewMode } from '../types'
import { normalizeTags } from './tags'
import { normalizeVisitLogs } from './visits'
import {
  PhotoStoreUnavailableError,
  collectPhotoRefs,
  deletePhotos,
  getAllPhotoKeys,
  hydratePlaces,
  isPhotoStoreAvailable,
  packPlacesForStorage,
  placesHaveDataPhotos,
  placesHavePhotoRefs,
  putPhotos,
} from './photoStore'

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
    // 보기 방식·API 키 같은 작은 설정값은 실패해도 앱 동작에 영향이 없다.
    // 장소 목록처럼 중요한 저장은 아래 savePlaces 가 실패를 사용자에게 알린다.
  }
}

/** QuotaExceededError 판별 (Chrome·Safari·Firefox 코드/이름 모두) */
export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { name?: string; code?: number; message?: string }
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014 ||
    /quota/i.test(String(e.message ?? ''))
  )
}

export type PlaceSaveFailure = 'quota' | 'unknown'
export type SavePlacesResult = { ok: true } | { ok: false; failure: PlaceSaveFailure }

function failureOf(err: unknown): PlaceSaveFailure {
  return isQuotaExceededError(err) ? 'quota' : 'unknown'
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

function writeStarterToStorage(starter: Place[]): void {
  try {
    window.localStorage.setItem(PLACES_KEY, JSON.stringify(starter))
  } catch {
    // 스타터 샘플은 다음에 다시 만들 수 있다
  }
}

/** localStorage 에서 장소 목록을 읽는다(사진 참조 키는 아직 풀지 않은 상태일 수 있다) */
function readPlacesFromLocalStorage(): Place[] {
  const raw = safeGet(PLACES_KEY)
  if (raw === null) {
    const starter = cloneStarterPlaces()
    writeStarterToStorage(starter)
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
    writeStarterToStorage(starter)
    return starter
  }
}

function setLocalStoragePlaces(json: string): SavePlacesResult {
  try {
    window.localStorage.setItem(PLACES_KEY, json)
    return { ok: true }
  } catch (err) {
    console.warn('[코코플레이스] 장소 목록을 localStorage에 저장하지 못했어요:', err)
    return { ok: false, failure: failureOf(err) }
  }
}

async function writePlacesNow(places: Place[]): Promise<SavePlacesResult> {
  const { places: packed, photos } = packPlacesForStorage(places)

  // 1) 사진 data URL 은 먼저 IndexedDB 에 저장한다 (이미 같은 값이 들어 있으면 건너뜀)
  if (photos.length > 0) {
    try {
      await putPhotos(photos)
    } catch (err) {
      if (err instanceof PhotoStoreUnavailableError) {
        // IndexedDB 를 쓸 수 없는 환경(사생활 보호 모드 등)에서는 예전처럼 사진을 포함해 localStorage 에 저장한다
        return setLocalStoragePlaces(JSON.stringify(places))
      }
      console.warn('[코코플레이스] IndexedDB 사진 저장 실패:', err)
      return { ok: false, failure: failureOf(err) }
    }
  }

  // 2) localStorage 에는 사진 대신 가벼운 참조 키가 담긴 목록을 저장한다
  const result = setLocalStoragePlaces(JSON.stringify(packed))
  if (!result.ok) return result

  // 3) 더 이상 쓰지 않는 사진 키를 정리한다(실패해도 저장 결과에는 영향 없음)
  try {
    const keep = new Set(collectPhotoRefs(packed))
    const keys = await getAllPhotoKeys()
    const stale = keys.filter((key) => !keep.has(key))
    if (stale.length > 0) await deletePhotos(stale)
  } catch (err) {
    console.warn('[코코플레이스] 오래된 사진 정리 실패:', err)
  }

  return { ok: true }
}

/** 저장 작업은 순서대로 하나씩 실행한다 — 빠르게 연달아 바꿔도 마지막 상태가 이긴다 */
let saveQueue: Promise<void> = Promise.resolve()

/**
 * 장소 목록을 저장한다. 사진(data URL)은 IndexedDB 로 옮기고 localStorage 에는 가벼운 참조 키만 남긴다.
 * IndexedDB·localStorage 어느 쪽이든 저장에 실패하면 조용히 넘기지 않고 실패 결과를 돌려준다.
 */
export function savePlaces(places: Place[]): Promise<SavePlacesResult> {
  const snapshot = places
  const run = saveQueue.then(() => writePlacesNow(snapshot))
  saveQueue = run.then(
    () => undefined,
    () => undefined,
  )
  return run.catch((err) => {
    console.warn('[코코플레이스] 장소 저장 중 오류:', err)
    return { ok: false as const, failure: failureOf(err) }
  })
}

export interface LoadPlacesResult {
  places: Place[]
  /** 기존 사진을 IndexedDB 로 옮기다 실패했을 때 */
  failure?: PlaceSaveFailure
}

/**
 * 앱 시작 시 장소 목록을 불러온다.
 * - localStorage 에 남은 사진 참조 키(`idb:…`)를 IndexedDB 의 실제 data URL 로 복원
 * - 기존에 localStorage 안에 있던 data:image 사진은 IndexedDB 로 자동 이전 + localStorage 경량화
 */
export async function loadPlacesHydrated(): Promise<LoadPlacesResult> {
  let places = readPlacesFromLocalStorage()
  if (placesHavePhotoRefs(places)) {
    places = await hydratePlaces(places)
  }
  let failure: PlaceSaveFailure | undefined
  if (placesHaveDataPhotos(places) && (await isPhotoStoreAvailable())) {
    const saved = await savePlaces(places)
    if (!saved.ok) failure = saved.failure
  }
  return { places, failure }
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
