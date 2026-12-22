import { supabase } from './supabase'
import { rowToPlace } from './placeSync'
import type { RemotePlaceRow, PlaceRowEntry } from './placeSync'
import { normalizeTags } from './tags'
import { normalizeVisitLogs } from './visits'
import type { Place, Room, RoomMember } from '../types'

/** public.rooms 한 행 */
export interface RoomRow {
  id: string
  name: string
  emoji: string
  invite_code: string
  owner_id: string
  created_at: string
}

/** 공유방 표시 순서를 저장하는 localStorage 키 — 방 목록(RoomsPage)과 상단 모임방 바(RoomBar)가 함께 쓴다 */
export const ROOM_ORDER_STORAGE_KEY = 'coco_place_room_order_v1'

/** 저장된 공유방 순서(방 id 배열). 깨진 값·중복은 버린다 */
export function loadRoomOrder(): string[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(ROOM_ORDER_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    const ids: string[] = []
    for (const value of parsed) {
      if (typeof value !== 'string') continue
      const id = value.trim()
      if (!id || seen.has(id)) continue
      seen.add(id)
      ids.push(id)
    }
    return ids
  } catch {
    return []
  }
}

/** 공유방 순서를 localStorage 에 저장한다. 저장이 막혀 있어도 화면 순서는 그대로 동작한다 */
export function saveRoomOrder(ids: string[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(ROOM_ORDER_STORAGE_KEY, JSON.stringify(ids))
  } catch {
    // 저장 공간 사용 불가(사파리 프라이빗 모드 등) — 메모리 상태만 유지
  }
}

/**
 * 저장된 순서대로 공유방을 정렬한다.
 * 순서 배열에 없는 새로 참여/생성한 방은 원래(참여한) 순서 그대로 뒤에 붙는다.
 */
export function sortRoomsByOrder(rooms: Room[], order: string[] = loadRoomOrder()): Room[] {
  if (rooms.length <= 1 || order.length === 0) return rooms.slice()
  const rank = new Map<string, number>()
  order.forEach((id, index) => rank.set(id, index))
  return rooms
    .map((room, index) => ({ room, index, rank: rank.get(room.id) }))
    .sort((a, b) => {
      if (a.rank !== undefined && b.rank !== undefined) return a.rank - b.rank
      if (a.rank !== undefined) return -1
      if (b.rank !== undefined) return 1
      return a.index - b.index
    })
    .map((entry) => entry.room)
}

/**
 * 현재 방 목록 기준으로 순서 배열을 정리한다.
 * 목록에서 사라진 방 id 는 빼고, 새로 생긴 방 id 는 끝에 붙인다.
 */
export function normalizeRoomOrder(rooms: Room[], order: string[] = loadRoomOrder()): string[] {
  const ids = new Set(rooms.map((room) => room.id))
  const next = order.filter((id) => ids.has(id))
  const inOrder = new Set(next)
  for (const room of rooms) {
    if (!inOrder.has(room.id)) {
      next.push(room.id)
      inOrder.add(room.id)
    }
  }
  return next
}

/** 방 하나가 삭제·나가기 됐을 때 저장 순서에서도 뺀다 */
export function removeRoomFromOrder(roomId: string): string[] {
  const next = loadRoomOrder().filter((id) => id !== roomId)
  saveRoomOrder(next)
  return next
}

/** 내가 이 공유방의 방장인지 — 삭제/나가기 안내와 버튼을 가른다 */
export function isRoomOwner(room: Room, userId?: string | null): boolean {
  if (room.role === 'owner') return true
  return Boolean(userId && room.owner_id === userId)
}

/** 공유방 초대 링크 — https://coco-places.vercel.app/?join=CODE */
export function buildInviteLink(inviteCode: string): string {
  const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'https://coco-places.vercel.app'
  return `${origin}/?join=${encodeURIComponent(inviteCode)}`
}

/** Supabase RPC·요청 오류(영문 코드)를 사용자에게 보여 줄 한국어 문구로 바꾼다 */
export function describeRoomError(raw: string): string {
  const msg = (raw ?? '').trim()
  const lower = msg.toLowerCase()
  if (!msg) return '요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.'
  if (lower.includes('room_not_found')) return '초대 코드에 맞는 공유방을 찾을 수 없어요. 코드를 다시 확인해 주세요.'
  if (lower.includes('room_name_required')) return '방 이름을 입력해 주세요.'
  if (lower.includes('room_name_too_long')) return '방 이름은 40자 이내로 입력해 주세요.'
  if (lower.includes('invite_code_required')) return '초대 코드를 입력해 주세요.'
  if (lower.includes('login_required') || lower.includes('jwt') || lower.includes('not authenticated'))
    return '로그인이 필요해요. 다시 로그인한 뒤 시도해 주세요.'
  if (
    lower.includes('does not exist') ||
    lower.includes('could not find the function') ||
    lower.includes('schema cache') ||
    lower.includes('permission denied')
  )
    return '공유방 기능을 준비 중이에요. 잠시 후 다시 시도해 주세요.'
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed'))
    return '인터넷 연결을 확인하고 다시 시도해 주세요.'
  if (lower.includes('row-level security') || lower.includes('violates row-level'))
    return '이 작업을 할 수 있는 권한이 없어요.'
  return '요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.'
}

function normalizeRoomRow(raw: Partial<RoomRow> | null | undefined): RoomRow | null {
  if (!raw || typeof raw !== 'object') return null
  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  if (!id || !name) return null
  return {
    id,
    name,
    emoji: typeof raw.emoji === 'string' && raw.emoji.trim() ? raw.emoji.trim() : '👥',
    invite_code: typeof raw.invite_code === 'string' ? raw.invite_code : '',
    owner_id: typeof raw.owner_id === 'string' ? raw.owner_id : '',
    created_at: typeof raw.created_at === 'string' ? raw.created_at : new Date().toISOString(),
  }
}

function unwrapSingleRow(data: unknown): Partial<RoomRow> | null {
  if (Array.isArray(data)) return (data[0] as Partial<RoomRow>) ?? null
  if (data && typeof data === 'object') return data as Partial<RoomRow>
  return null
}

/** 내가 참여 중인 공유방 목록 (내 room_members 정보 포함, 참여한 순) */
export async function fetchMyRooms(userId: string): Promise<Room[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('room_members')
    .select('role, display_name, joined_at, rooms(id, name, emoji, invite_code, owner_id, created_at)')
    .eq('user_id', userId)
    .order('joined_at', { ascending: true })
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as Array<{
    role?: string
    display_name?: string | null
    joined_at?: string
    rooms?: Partial<RoomRow> | Partial<RoomRow>[] | null
  }>
  const rooms: Room[] = []
  for (const row of rows) {
    const embedded = Array.isArray(row.rooms) ? row.rooms[0] : row.rooms
    const base = normalizeRoomRow(embedded)
    if (!base) continue
    rooms.push({
      ...base,
      role: row.role === 'owner' ? 'owner' : 'member',
      my_display_name: typeof row.display_name === 'string' && row.display_name.trim() ? row.display_name.trim() : undefined,
    })
  }
  return rooms
}

/** 방 만들기 RPC — 초대 코드 생성 + 방장 자동 등록 후 방 정보를 돌려준다 */
export async function createRoom(name: string, emoji: string): Promise<Room> {
  if (!supabase) throw new Error('로그인이 필요해요.')
  const { data, error } = await supabase.rpc('create_room', { p_name: name.trim(), p_emoji: emoji || '👥' })
  if (error) throw new Error(error.message)
  const base = normalizeRoomRow(unwrapSingleRow(data))
  if (!base) throw new Error('방을 만들지 못했어요. 잠시 후 다시 시도해 주세요.')
  return { ...base, role: 'owner' }
}

/** 초대 코드로 참여 RPC — 대소문자 무시, 이미 멤버면 그대로 방을 돌려준다 */
export async function joinRoomByCode(code: string): Promise<Room> {
  if (!supabase) throw new Error('로그인이 필요해요.')
  const { data, error } = await supabase.rpc('join_room_by_code', { p_code: code })
  if (error) throw new Error(error.message)
  const base = normalizeRoomRow(unwrapSingleRow(data))
  if (!base) throw new Error('초대 코드에 맞는 공유방을 찾을 수 없어요.')
  return base
}

/** 방 멤버 목록 (방장 먼저, 참여한 순) */
export async function fetchRoomMembers(roomId: string): Promise<RoomMember[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('room_members')
    .select('room_id, user_id, role, display_name, joined_at')
    .eq('room_id', roomId)
    .order('joined_at', { ascending: true })
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as Array<Partial<RoomMember>>
  const members: RoomMember[] = rows
    .filter((r): r is RoomMember => typeof r.room_id === 'string' && typeof r.user_id === 'string')
    .map((r): RoomMember => ({
      room_id: r.room_id,
      user_id: r.user_id,
      role: r.role === 'owner' ? 'owner' : 'member',
      display_name: typeof r.display_name === 'string' ? r.display_name : null,
      joined_at: typeof r.joined_at === 'string' ? r.joined_at : new Date().toISOString(),
    }))
  return members.sort((a, b) => (a.role === b.role ? 0 : a.role === 'owner' ? -1 : 1))
}

/** 방 나가기 — 내 room_members 행을 지운다 */
export async function leaveRoom(roomId: string, userId: string): Promise<void> {
  if (!supabase) throw new Error('로그인이 필요해요.')
  const { error } = await supabase.from('room_members').delete().eq('room_id', roomId).eq('user_id', userId)
  if (error) throw new Error(error.message)
}

/** 방 삭제 (방장만) — room_members · 방 장소도 on delete cascade 로 함께 지워진다 */
export async function deleteRoom(roomId: string): Promise<void> {
  if (!supabase) throw new Error('로그인이 필요해요.')
  const { error } = await supabase.from('rooms').delete().eq('id', roomId)
  if (error) throw new Error(error.message)
}

/** 공유방 요약 수치 — 멤버 수 · 장소 수 */
export interface RoomStats {
  members: number
  places: number
}

/** 공유방 멤버 수·장소 수 (RLS: 방 멤버만 조회할 수 있다) */
export async function fetchRoomStats(roomId: string): Promise<RoomStats> {
  if (!supabase) return { members: 0, places: 0 }
  const [membersRes, placesRes] = await Promise.all([
    supabase.from('room_members').select('user_id', { count: 'exact', head: true }).eq('room_id', roomId),
    supabase.from('places').select('id', { count: 'exact', head: true }).eq('room_id', roomId),
  ])
  if (membersRes.error) throw new Error(membersRes.error.message)
  if (placesRes.error) throw new Error(placesRes.error.message)
  return { members: membersRes.count ?? 0, places: placesRes.count ?? 0 }
}

/** 공유방 장소 목록 (sort_order 오름차순) */
export async function fetchRoomPlaces(roomId: string): Promise<Place[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('places')
    .select('*')
    .eq('room_id', roomId)
    .order('sort_order', { ascending: true })
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as Array<Partial<RemotePlaceRow>>
  const places = rows.map((row) => rowToPlace(row)).filter((p): p is Place => p !== null)
  places.forEach((p) => {
    p.room_id = roomId
  })
  return places
}

/** 공유방에 새 장소를 넣는다 — 작성자(user_id) = 나, room_id · author_name 포함 */
export async function insertRemoteRoomPlaces(
  roomId: string,
  userId: string,
  authorName: string | null,
  entries: PlaceRowEntry[],
): Promise<void> {
  if (!supabase || entries.length === 0) return
  const rows = entries.map(({ place, sortOrder }) => ({
    id: place.id,
    user_id: userId,
    title: place.title,
    summary: place.summary ?? '',
    category: place.category?.trim() || '기타',
    region: place.region ?? '',
    status: place.status === 'visited' ? 'visited' : 'wish',
    url: place.url ?? '',
    map_url: place.map_url ?? '',
    phone: place.phone ?? '',
    image: place.image_url ?? '',
    lat: typeof place.lat === 'number' && Number.isFinite(place.lat) ? place.lat : null,
    lng: typeof place.lng === 'number' && Number.isFinite(place.lng) ? place.lng : null,
    memo: place.memo ?? '',
    pin_rotation: typeof place.pin_rotation === 'number' && Number.isFinite(place.pin_rotation) ? place.pin_rotation : 0,
    sort_order: sortOrder,
    created_at: place.created_at || new Date().toISOString(),
    updated_at: place.updated_at ?? place.created_at ?? new Date().toISOString(),
    visited_at: place.status === 'visited' ? (place.visited_at ?? null) : null,
    room_id: roomId,
    author_name: authorName ?? place.author_name ?? null,
    revisit: place.revisit === true,
    tags: normalizeTags(place.tags),
    visit_logs: normalizeVisitLogs(place.visit_logs),
  }))
  // 같은 id 가 이미 있으면(재시도·연속 변경) unique 충돌(409) 대신 같은 내용으로 덮어쓴다
  const { error } = await supabase.from('places').upsert(rows, { onConflict: 'user_id,id' })
  if (error) throw new Error(error.message)
}

/**
 * 공유방의 기존 장소들을 수정한다.
 * 누가 담았든(user_id 불일치) 방 멤버면 UPDATE RLS 로 수정되므로, upsert 대신 update 로 보낸다.
 */
export async function updateRemoteRoomPlaces(roomId: string, entries: PlaceRowEntry[]): Promise<void> {
  if (!supabase || entries.length === 0) return
  for (const { place, sortOrder } of entries) {
    let query = supabase
      .from('places')
      .update({
        title: place.title,
        summary: place.summary ?? '',
        category: place.category?.trim() || '기타',
        region: place.region ?? '',
        status: place.status === 'visited' ? 'visited' : 'wish',
        url: place.url ?? '',
        map_url: place.map_url ?? '',
        phone: place.phone ?? '',
        image: place.image_url ?? '',
        lat: typeof place.lat === 'number' && Number.isFinite(place.lat) ? place.lat : null,
        lng: typeof place.lng === 'number' && Number.isFinite(place.lng) ? place.lng : null,
        memo: place.memo ?? '',
        pin_rotation: typeof place.pin_rotation === 'number' && Number.isFinite(place.pin_rotation) ? place.pin_rotation : 0,
        sort_order: sortOrder,
        updated_at: place.updated_at ?? new Date().toISOString(),
        visited_at: place.status === 'visited' ? (place.visited_at ?? null) : null,
        author_name: place.author_name ?? null,
        revisit: place.revisit === true,
        tags: normalizeTags(place.tags),
        visit_logs: normalizeVisitLogs(place.visit_logs),
      })
      .eq('room_id', roomId)
      .eq('id', place.id)
    if (place.user_id) query = query.eq('user_id', place.user_id)
    const { error } = await query
    if (error) throw new Error(error.message)
  }
}

/** 공유방에서 삭제된 장소 id 들을 지운다 (본인 장소 또는 방장) */
export async function deleteRemoteRoomPlaces(roomId: string, ids: string[]): Promise<void> {
  if (!supabase || ids.length === 0) return
  const { error } = await supabase.from('places').delete().eq('room_id', roomId).in('id', ids)
  if (error) throw new Error(error.message)
}

export interface RoomPlaceDiff {
  inserts: PlaceRowEntry[]
  updates: PlaceRowEntry[]
  deletes: string[]
}

/** 공유방 장소 서명 — 내용·순서(index)·작성자가 모두 같아야 같은 서명 */
function roomPlaceSignature(place: Place, index: number): string {
  return JSON.stringify([
    place.id,
    place.user_id ?? '',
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
    place.revisit === true,
    normalizeTags(place.tags),
    normalizeVisitLogs(place.visit_logs),
    index,
  ])
}

export function diffRoomPlaces(prev: Place[], next: Place[]): RoomPlaceDiff {
  const prevSignatures = new Map<string, string>()
  prev.forEach((place, index) => prevSignatures.set(place.id, roomPlaceSignature(place, index)))

  const nextIds = new Set<string>()
  const inserts: PlaceRowEntry[] = []
  const updates: PlaceRowEntry[] = []
  next.forEach((place, sortOrder) => {
    nextIds.add(place.id)
    const prevSig = prevSignatures.get(place.id)
    if (prevSig === undefined) {
      inserts.push({ place, sortOrder })
    } else if (prevSig !== roomPlaceSignature(place, sortOrder)) {
      updates.push({ place, sortOrder })
    }
  })

  const deletes: string[] = []
  for (const place of prev) {
    if (!nextIds.has(place.id)) deletes.push(place.id)
  }
  return { inserts, updates, deletes }
}

/**
 * 공유방 장소 실시간 구독 — 다른 멤버가 추가·수정·삭제하면 콜백을 부른다.
 * Supabase Realtime(postgres_changes)은 RLS 를 그대로 적용해 그 방 멤버에게만 전달된다.
 */
let roomChannelSeq = 0

export function subscribeRoomPlaces(roomId: string, onChange: () => void): () => void {
  const client = supabase
  if (!client) return () => {}
  try {
    // 같은 방을 빠르게 나갔다 다시 들어올 때 이전 채널 정리가 끝나기 전에 같은 이름으로
    // 구독하면 409 Conflict 가 나므로, 구독마다 고유한 토픽을 쓴다.
    const topic = `room-places:${roomId}:${++roomChannelSeq}`
    const channel = client
      .channel(topic)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'places', filter: `room_id=eq.${roomId}` },
        () => onChange(),
      )
      .subscribe()
    return () => {
      void client.removeChannel(channel)
    }
  } catch (err) {
    console.warn('[코코플레이스] 공유방 실시간 구독 실패 — 탭 포커스 시 새로고침으로 동작합니다:', err)
    return () => {}
  }
}
