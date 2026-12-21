import { supabase } from './supabase'
import { groupPlacesByStatus } from './placeOrder'
import { normalizeTags } from './tags'
import { normalizeVisitLogs } from './visits'
import type { Place, PlaceStatus, VisitLog } from '../types'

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
  phone?: string
  image: string
  lat: number | null
  lng: number | null
  memo: string
  pin_rotation: number
  sort_order: number
  created_at: string
  updated_at: string
  visited_at: string | null
  /** 공유방 장소일 때 방 id (개인 장소는 null) */
  room_id?: string | null
  /** 공유방에서 누가 담았는지 표시용 이름 */
  author_name?: string | null
  /** `또 갈래` 여부 (기본 false) */
  revisit?: boolean | null
  /** 실용 태그 배열 (jsonb, 기본 '[]') */
  tags?: string[] | null
  /** 누적 방문 기록 배열 (jsonb, 기본 '[]') — [{ id, date, memo?, photos?: string[] }] */
  visit_logs?: VisitLog[] | null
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
    user_id: place.user_id ?? userId,
    title: place.title,
    summary: place.summary ?? '',
    category: place.category?.trim() || '기타',
    region: place.region ?? '',
    status: place.status === 'visited' ? 'visited' : 'wish',
    url: place.url ?? '',
    map_url: place.map_url ?? '',
    phone: place.phone ?? '',
    image: place.image_url ?? '',
    lat: toFiniteNumber(place.lat),
    lng: toFiniteNumber(place.lng),
    memo: place.memo ?? '',
    pin_rotation: toFiniteNumber(place.pin_rotation) ?? 0,
    sort_order: sortOrder,
    created_at: createdAt,
    updated_at: place.updated_at ?? createdAt,
    visited_at: place.status === 'visited' ? (place.visited_at ?? null) : null,
    room_id: place.room_id ?? null,
    author_name: place.author_name ?? null,
    revisit: place.revisit === true,
    tags: normalizeTags(place.tags),
    visit_logs: normalizeVisitLogs(place.visit_logs),
  }
}

/** Supabase 행 → 로컬 Place. 제목이 비어 있으면 버린다 */
export function rowToPlace(
  raw: Partial<RemotePlaceRow> & { image_url?: string; user_id?: string | null; room_id?: string | null; author_name?: string | null },
): Place | null {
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
    phone: String(raw.phone ?? '').trim(),
    image_url: String(raw.image ?? raw.image_url ?? ''),
    lat: toFiniteNumber(raw.lat),
    lng: toFiniteNumber(raw.lng),
    pin_rotation: Math.max(-5, Math.min(5, toFiniteNumber(raw.pin_rotation) ?? 0)),
    created_at: String(raw.created_at ?? new Date().toISOString()),
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : undefined,
    room_id: typeof raw.room_id === 'string' && raw.room_id ? raw.room_id : null,
    author_name: typeof raw.author_name === 'string' && raw.author_name ? raw.author_name : null,
    user_id: typeof raw.user_id === 'string' && raw.user_id ? raw.user_id : null,
    revisit: raw.revisit === true,
    tags: normalizeTags(raw.tags),
    visit_logs: normalizeVisitLogs(raw.visit_logs),
  }
}

/** 회원가입 결과 — error 가 없어도 이메일 확인이 필요하면 아직 로그인되지 않는다 */
export interface SignUpResult {
  error: string | null
  needsEmailConfirmation?: boolean
}

/** Supabase Auth 가 돌려주는 영문 오류를 사용자에게 보여 줄 한국어로 바꾼다 */
export function describeAuthError(message: string): string {
  const raw = (message ?? '').trim()
  const lower = raw.toLowerCase()
  if (!raw) return '로그인에 실패했어요. 잠시 후 다시 시도해 주세요.'
  if (lower.includes('invalid login credentials')) return '이메일 또는 비밀번호가 올바르지 않아요.'
  if (lower.includes('email not confirmed'))
    return '이메일 확인이 아직 안 됐어요. 메일함(스팸함 포함)의 확인 메일을 눌러 주세요.'
  if (lower.includes('user already registered') || lower.includes('already been registered'))
    return '이미 가입된 이메일이에요. 이메일·비밀번호로 로그인해 주세요.'
  if (lower.includes('password should be at least') || lower.includes('password is too short'))
    return '비밀번호는 6자 이상으로 만들어 주세요.'
  if (lower.includes('weak password') || lower.includes('password should contain'))
    return '비밀번호가 너무 단순해요. 다른 비밀번호로 만들어 주세요.'
  if (lower.includes('rate limit') || lower.includes('too many requests') || lower.includes('security purposes'))
    return '요청이 너무 잦아요. 잠시 후 다시 시도해 주세요.'
  if (lower.includes('should be different from the old password'))
    return '지금 쓰는 비밀번호와 다른 새 비밀번호를 입력해 주세요.'
  if (lower.includes('auth session missing') || lower.includes('session not found'))
    return '로그인이 필요해요. 다시 로그인한 뒤 시도해 주세요.'
  if (lower.includes('jwt expired') || lower.includes('invalid jwt') || lower.includes('token is expired'))
    return '로그인이 만료됐어요. 다시 로그인한 뒤 시도해 주세요.'
  if (lower.includes('unable to validate email address'))
    return '이메일 주소를 정확히 입력해 주세요.'
  if (lower.includes('provider is not enabled') || lower.includes('unsupported provider'))
    return '이 로그인 방법이 아직 설정되지 않았어요. 다른 방법으로 로그인해 주세요.'
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed'))
    return '인터넷 연결을 확인하고 다시 시도해 주세요.'
  return raw
}

/** 코코플레이스 아이디 로그인 — 이메일 + 비밀번호 */
export async function signInWithEmailPassword(
  email: string,
  password: string,
): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase 환경변수가 설정되지 않았어요' }
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
  return { error: error ? describeAuthError(error.message) : null }
}

/** 코코플레이스 아이디 회원가입 — 이메일 + 비밀번호(6자 이상) */
export async function signUpWithEmailPassword(email: string, password: string): Promise<SignUpResult> {
  if (!supabase) return { error: 'Supabase 환경변수가 설정되지 않았어요' }
  const { data, error } = await supabase.auth.signUp({ email: email.trim(), password })
  if (error) return { error: describeAuthError(error.message) }
  // 이메일 확인이 켜져 있으면 이미 가입된 이메일은 오류 대신 identities: [] 로 돌아온다(이메일 중복 노출 방지)
  const identities = data.user?.identities
  if (!data.session && Array.isArray(identities) && identities.length === 0) {
    return { error: '이미 가입된 이메일이에요. 이메일·비밀번호로 로그인해 주세요.' }
  }
  // 세션이 없으면 Supabase 가 보낸 가입 확인 메일을 눌러야 로그인이 된다
  return { error: null, needsEmailConfirmation: !data.session }
}

/** 로그아웃 — 이 기기의 localStorage 장소는 그대로 남는다 */
export async function signOut(): Promise<{ error: string | null }> {
  if (!supabase) return { error: null }
  const { error } = await supabase.auth.signOut()
  return { error: error ? error.message : null }
}

/** 로그인한 계정의 비밀번호 변경 — supabase.auth.updateUser({ password }) */
export async function updatePassword(password: string): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase 환경변수가 설정되지 않았어요' }
  const { error } = await supabase.auth.updateUser({ password })
  return { error: error ? describeAuthError(error.message) : null }
}

/**
 * 비밀번호 찾기 — 가입한 이메일로 재설정 링크를 보낸다.
 * 메일의 링크를 누르면 redirectTo(앱 첫 화면 '/') 로 돌아오며,
 * App 의 onAuthStateChange 가 PASSWORD_RECOVERY 이벤트를 받아 새 비밀번호 설정 모달을 연다.
 */
export async function requestPasswordReset(email: string): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase 환경변수가 설정되지 않았어요' }
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: window.location.origin + '/',
    })
    return { error: error ? describeAuthError(error.message) : null }
  } catch (err) {
    console.warn('[코코플레이스] 비밀번호 재설정 메일 요청 실패:', err)
    return { error: '인터넷 연결을 확인하고 다시 시도해 주세요.' }
  }
}

/**
 * 회원 탈퇴 — 서버 함수(/api/delete-account)가 access token 으로 본인을 확인한 뒤
 * public.places 의 내 장소와 계정을 모두 삭제한다. (service_role 키는 서버에만 있다)
 */
export async function deleteAccountWithServer(accessToken: string): Promise<{ error: string | null }> {
  try {
    const res = await fetch('/api/delete-account', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    let payload: { error?: string; message?: string } | null = null
    try {
      payload = (await res.json()) as { error?: string; message?: string }
    } catch {
      payload = null
    }
    if (res.ok) return { error: null }
    if (res.status === 401) {
      return { error: '로그인이 만료됐어요. 다시 로그인한 뒤 시도해 주세요.' }
    }
    if (payload && typeof payload.message === 'string' && payload.message.trim()) {
      return { error: payload.message.trim() }
    }
    if (res.status === 404) {
      return { error: '회원 탈퇴 기능을 찾을 수 없어요. 잠시 후 다시 시도해 주세요.' }
    }
    return { error: '회원 탈퇴에 실패했어요. 잠시 후 다시 시도해 주세요.' }
  } catch (err) {
    console.warn('[코코플레이스] 회원 탈퇴 요청 실패:', err)
    return { error: '인터넷 연결을 확인하고 다시 시도해 주세요.' }
  }
}

/** 원격 public.places 에서 이 사용자의 '개인 장소'(room_id is null)만 sort_order 오름차순으로 가져온다 */
export async function fetchRemotePlaces(userId: string): Promise<Place[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('places')
    .select('*')
    .eq('user_id', userId)
    .is('room_id', null)
    .order('sort_order', { ascending: true })
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as Array<Partial<RemotePlaceRow>>
  return rows.map((row) => rowToPlace(row)).filter((p): p is Place => p !== null)
}

/** 변경된 장소들을 원격에 upsert 한다 (기본 키 user_id, id) — 개인 장소 전용(room_id null) */
export async function upsertRemotePlaces(userId: string, entries: PlaceRowEntry[]): Promise<void> {
  if (!supabase || entries.length === 0) return
  const rows = entries.map(({ place, sortOrder }) => ({
    ...placeToRow(userId, place, sortOrder),
    room_id: null,
    author_name: null,
  }))
  const { error } = await supabase.from('places').upsert(rows, { onConflict: 'user_id,id' })
  if (error) throw new Error(error.message)
}

/** 삭제된 장소 id 들을 원격에서 지운다 — 개인 장소(room_id null)만 */
export async function deleteRemotePlaces(userId: string, ids: string[]): Promise<void> {
  if (!supabase || ids.length === 0) return
  const { error } = await supabase.from('places').delete().eq('user_id', userId).is('room_id', null).in('id', ids)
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
    if (place.room_id) return false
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
    place.phone ?? '',
    place.image_url,
    place.lat,
    place.lng,
    place.pin_rotation,
    place.created_at,
    place.updated_at ?? '',
    place.room_id ?? '',
    place.author_name ?? '',
    place.user_id ?? '',
    place.revisit === true,
    normalizeTags(place.tags),
    normalizeVisitLogs(place.visit_logs),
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
