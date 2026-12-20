import { supabase } from './supabase'
import { groupPlacesByStatus } from './placeOrder'
import type { Place, PlaceStatus } from '../types'

/** 로그인·동기화 UI 상태 */
export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error'

/** public.places 테이블 한 행 (SQL 스키마: supabase/schema.sql) */
export interface RemotePlaceRow {
  id: string
  user_id: string
  title: string
  summary: string
  category: string
  region: string
  status: PlaceStatus
  url: string
  map_url: string
  image: string
  lat: number | null
  lng: number | null
  memo: string
  pin_rotation: number
  sort_order: number
  created_at: string
  updated_at: string
  visited_at: string | null
}

export interface PlaceRowEntry {
  place: Place
  sortOrder: number
}

export interface LoginSyncResult {
  /** 원격 + 로컬 병합 후 정렬된 최종 목록 */
  places: Place[]
  /** 병합 전 원격에 있던 장소 수 */
  remoteCount: number
  /** 원격으로 새로 올린(로컬에만 있던) 장소 수 */
  uploadedCount: number
}

export interface PlaceDiff {
  upserts: PlaceRowEntry[]
  deletes: string[]
}

function toFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** 로컬 Place → Supabase 행. 로컬 `image_url` 은 원격 `image` 컬럼에 저장한다 */
export function placeToRow(userId: string, place: Place, sortOrder: number): RemotePlaceRow {
  const createdAt = place.created_at || new Date().toISOString()
  return {
    id: place.id,
    user_id: userId,
    title: place.title,
    summary: place.summary ?? '',
    category: place.category?.trim() || '기타',
    region: place.region ?? '',
    status: place.status === 'visited' ? 'visited' : 'wish',
    url: place.url ?? '',
    map_url: place.map_url ?? '',
    image: place.image_url ?? '',
    lat: toFiniteNumber(place.lat),
    lng: toFiniteNumber(place.lng),
    memo: place.memo ?? '',
    pin_rotation: toFiniteNumber(place.pin_rotation) ?? 0,
    sort_order: sortOrder,
    created_at: createdAt,
    updated_at: place.updated_at ?? createdAt,
    visited_at: place.status === 'visited' ? (place.visited_at ?? null) : null,
  }
}

/** Supabase 행 → 로컬 Place. 제목이 비어 있으면 버린다 */
export function rowToPlace(raw: Partial<RemotePlaceRow> & { image_url?: string }): Place | null {
  if (!raw || typeof raw !== 'object') return null
  const title = String(raw.title ?? '').trim()
  if (!title) return null
  const status: PlaceStatus = raw.status === 'visited' ? 'visited' : 'wish'
  return {
    id: String(raw.id ?? `place-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
    title,
    summary: String(raw.summary ?? ''),
    region: String(raw.region ?? '').trim(),
    category: String(raw.category ?? '').trim() || '기타',
    status,
    visited_at: status === 'visited' ? (raw.visited_at ?? new Date().toISOString()) : null,
    memo: String(raw.memo ?? ''),
    url: String(raw.url ?? ''),
    map_url: String(raw.map_url ?? '').trim(),
    image_url: String(raw.image ?? raw.image_url ?? ''),
    lat: toFiniteNumber(raw.lat),
    lng: toFiniteNumber(raw.lng),
    pin_rotation: Math.max(-5, Math.min(5, toFiniteNumber(raw.pin_rotation) ?? 0)),
    created_at: String(raw.created_at ?? new Date().toISOString()),
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : undefined,
  }
}

/** 구글 OAuth 로그인 시작 — 성공하면 Google 동의 화면으로 이동한다 */
export async function signInWithGoogle(): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase 환경변수가 설정되지 않았어요' }
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin },
  })
  return { error: error ? error.message : null }
}

/** 이메일 6자리 코드(OTP) 발송 — 앱 안에서 바로 로그인할 수 있게 메일로 숫자 코드를 보낸다 */
export async function sendEmailOtp(email: string): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase 환경변수가 설정되지 않았어요' }
  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim(),
    options: { shouldCreateUser: true },
  })
  return { error: error ? error.message : null }
}

/** 이메일로 받은 6자리 코드 확인 로그인 — 성공 시 onAuthStateChange 가 세션·동기화를 이어서 처리한다 */
export async function verifyEmailOtp(email: string, token: string): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase 환경변수가 설정되지 않았어요' }
  const { error } = await supabase.auth.verifyOtp({
    email: email.trim(),
    token: token.trim(),
    type: 'email',
  })
  return { error: error ? error.message : null }
}

/** 로그아웃 — 이 기기의 localStorage 장소는 그대로 남는다 */
export async function signOut(): Promise<{ error: string | null }> {
  if (!supabase) return { error: null }
  const { error } = await supabase.auth.signOut()
  return { error: error ? error.message : null }
}

/** 원격 public.places 에서 이 사용자의 장소를 sort_order 오름차순으로 가져온다 */
export async function fetchRemotePlaces(userId: string): Promise<Place[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('places')
    .select('*')
    .eq('user_id', userId)
    .order('sort_order', { ascending: true })
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as Array<Partial<RemotePlaceRow>>
  return rows.map((row) => rowToPlace(row)).filter((p): p is Place => p !== null)
}

/** 변경된 장소들을 원격에 upsert 한다 (기본 키 user_id, id) */
export async function upsertRemotePlaces(userId: string, entries: PlaceRowEntry[]): Promise<void> {
  if (!supabase || entries.length === 0) return
  const rows = entries.map(({ place, sortOrder }) => placeToRow(userId, place, sortOrder))
  const { error } = await supabase.from('places').upsert(rows, { onConflict: 'user_id,id' })
  if (error) throw new Error(error.message)
}

/** 삭제된 장소 id 들을 원격에서 지운다 */
export async function deleteRemotePlaces(userId: string, ids: string[]): Promise<void> {
  if (!supabase || ids.length === 0) return
  const { error } = await supabase.from('places').delete().eq('user_id', userId).in('id', ids)
  if (error) throw new Error(error.message)
}

/**
 * 로그인 직후 초기 동기화.
 * 1) 원격 목록을 sort_order asc 로 조회
 * 2) 원격이 비어 있으면 로컬 전체를 그대로 업로드
 * 3) 원격에 이미 데이터가 있으면 `starter-` 샘플은 건너뛰고, 로컬에만 있는 사용자 장소만 병합 업로드
 * 4) 가볼 곳 위 / 다녀온 곳 아래로 정리한 최종 목록을 돌려준다(localStorage 캐시는 호출부에서 저장)
 */
export async function syncPlacesOnLogin(userId: string, localPlaces: Place[]): Promise<LoginSyncResult> {
  if (!supabase) throw new Error('Supabase 환경변수가 설정되지 않았어요')
  const remote = await fetchRemotePlaces(userId)
  const remoteIsEmpty = remote.length === 0
  const remoteIds = new Set(remote.map((p) => p.id))

  const localOnly = localPlaces.filter((place) => {
    if (remoteIds.has(place.id)) return false
    // 원격에 이미 데이터가 있으면 starter- 샘플은 중복 추가하지 않는다
    if (!remoteIsEmpty && place.id.startsWith('starter-')) return false
    return true
  })

  const merged = groupPlacesByStatus([...remote, ...localOnly])

  if (localOnly.length > 0) {
    const localOnlyIds = new Set(localOnly.map((p) => p.id))
    const entries: PlaceRowEntry[] = []
    merged.forEach((place, sortOrder) => {
      if (localOnlyIds.has(place.id)) entries.push({ place, sortOrder })
    })
    await upsertRemotePlaces(userId, entries)
  }

  return { places: merged, remoteCount: remote.length, uploadedCount: localOnly.length }
}

/** 비교용 서명 — 내용과 순서(index)가 모두 같아야 같은 서명이 나온다 */
function placeSignature(place: Place, index: number): string {
  return JSON.stringify([
    place.id,
    place.title,
    place.summary,
    place.region,
    place.category,
    place.status,
    place.visited_at,
    place.memo,
    place.url,
    place.map_url ?? '',
    place.image_url,
    place.lat,
    place.lng,
    place.pin_rotation,
    place.created_at,
    place.updated_at ?? '',
    index,
  ])
}

/** 이전에 클라우드와 맞춘 목록(prev)과 현재 목록(next)을 비교해 upsert 할 행과 delete 할 id 를 뽑는다 */
export function diffPlaces(prev: Place[], next: Place[]): PlaceDiff {
  const prevSignatures = new Map<string, string>()
  prev.forEach((place, index) => prevSignatures.set(place.id, placeSignature(place, index)))

  const nextIds = new Set<string>()
  const upserts: PlaceRowEntry[] = []
  next.forEach((place, sortOrder) => {
    nextIds.add(place.id)
    if (prevSignatures.get(place.id) !== placeSignature(place, sortOrder)) {
      upserts.push({ place, sortOrder })
    }
  })

  const deletes: string[] = []
  for (const place of prev) {
    if (!nextIds.has(place.id)) deletes.push(place.id)
  }

  return { upserts, deletes }
}
