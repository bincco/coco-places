import { supabase } from './supabase'
import type { Room } from '../types'

/**
 * 코코플레이스 — 공유방 목록 아래 `모임 새 소식`
 *
 * · 참여 중인 공유방들의 최근 활동(새로 담긴 장소 · `여기 갈래?` 투표)을
 *   기존 public.places · public.place_votes 에서 RLS 범위 그대로 가볍게 읽어 온다.
 * · 방마다 최신 장소 1개 + 가장 활발한 투표 1개를 후보로 두고,
 *   최근 2주 안의 활동만 골라 방을 번갈아 최대 3줄로 보여 준다.
 */

export type RoomNewsKind = 'place' | 'vote'

export interface RoomNewsItem {
  /** 목록 key (예: place:room-a:room-place-a) */
  id: string
  kind: RoomNewsKind
  roomId: string
  roomName: string
  roomEmoji: string
  /** 한 줄 요약 (예: 효정 님이 「성주 카페 소소」를 새로 담았어요) */
  text: string
  /** 사람이 읽는 시각 (예: 2일 전 · 12월 20일) */
  when: string
  /** 정렬용 ISO 시각 */
  at: string
  /** 소식의 대상 장소 id */
  placeId: string
}

interface PlaceRowLite {
  id?: unknown
  room_id?: unknown
  title?: unknown
  author_name?: unknown
  created_at?: unknown
}

interface VoteRowLite {
  place_id?: unknown
  room_id?: unknown
  user_name?: unknown
  vote?: unknown
  updated_at?: unknown
}

/** 이 기간 안에 생긴 활동만 '새 소식'으로 보여 준다 */
export const ROOM_NEWS_LOOKBACK_DAYS = 14
/** 목록에 보여 줄 최대 줄 수 */
export const ROOM_NEWS_MAX_ITEMS = 3

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function parseTime(value: unknown): number {
  const s = text(value)
  if (!s) return NaN
  const t = Date.parse(s)
  return Number.isNaN(t) ? NaN : t
}

/** 한글 마지막 글자의 받침 여부에 맞춰 목적격 조사 `을`/`를`을 고른다 */
function objectParticle(word: string): '을' | '를' {
  const last = word.trim().slice(-1)
  const code = last.charCodeAt(0)
  if (Number.isNaN(code) || code < 0xac00 || code > 0xd7a3) return '를'
  return (code - 0xac00) % 28 !== 0 ? '을' : '를'
}

/** ISO 시각 → `방금 전` · `5분 전` · `3시간 전` · `2일 전` · `12월 20일` */
export function formatNewsWhen(iso: string, now: number = Date.now()): string {
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return ''
  const diff = Math.max(0, now - t)
  const min = Math.floor(diff / 60000)
  if (min < 1) return '방금 전'
  if (min < 60) return `${min}분 전`
  const hour = Math.floor(min / 60)
  if (hour < 24) return `${hour}시간 전`
  const day = Math.floor(hour / 24)
  if (day < 7) return `${day}일 전`
  const d = new Date(t)
  return `${d.getMonth() + 1}월 ${d.getDate()}일`
}

interface PlaceCandidate {
  id: string
  title: string
  author: string
  at: number
  iso: string
}

interface VoteGroup {
  placeId: string
  roomId: string
  want: number
  pass: number
  last: number
}

/** 받아온 장소·투표 행에서 방별 최신 소식을 골라 최대 3줄로 추린다 (순수 함수) */
export function buildRoomNews(
  rooms: Room[],
  places: PlaceRowLite[],
  votes: VoteRowLite[],
  now: number = Date.now(),
): RoomNewsItem[] {
  if (rooms.length === 0) return []
  const cutoff = now - ROOM_NEWS_LOOKBACK_DAYS * 24 * 60 * 60 * 1000
  const roomById = new Map(rooms.map((room) => [room.id, room] as const))
  // placeId → 제목 — 투표 소식도 장소 이름을 보여 줄 수 있게 함께 모은다
  const titleById = new Map<string, string>()
  const placesByRoom = new Map<string, PlaceCandidate[]>()

  for (const row of places) {
    const roomId = text(row.room_id)
    const id = text(row.id)
    if (!roomId || !id || !roomById.has(roomId)) continue
    const title = text(row.title) || '이름 없는 장소'
    titleById.set(id, title)
    const t = parseTime(row.created_at)
    if (Number.isNaN(t) || t < cutoff) continue
    const list = placesByRoom.get(roomId) ?? []
    list.push({ id, title, author: text(row.author_name), at: t, iso: new Date(t).toISOString() })
    placesByRoom.set(roomId, list)
  }

  // (방, 장소)마다 가고 싶어요/패스 수와 마지막 표 시각을 모은다
  const groups = new Map<string, VoteGroup>()
  for (const row of votes) {
    const roomId = text(row.room_id)
    const placeId = text(row.place_id)
    if (!roomId || !placeId || !roomById.has(roomId)) continue
    const t = parseTime(row.updated_at)
    if (Number.isNaN(t) || t < cutoff) continue
    const vote = row.vote === 'want' ? 'want' : row.vote === 'pass' ? 'pass' : null
    if (!vote) continue
    const key = `${roomId}\u0001${placeId}`
    let group = groups.get(key)
    if (!group) {
      group = { placeId, roomId, want: 0, pass: 0, last: 0 }
      groups.set(key, group)
    }
    if (vote === 'want') group.want += 1
    else group.pass += 1
    if (t > group.last) group.last = t
  }
  const votesByRoom = new Map<string, VoteGroup[]>()
  for (const group of groups.values()) {
    const list = votesByRoom.get(group.roomId) ?? []
    list.push(group)
    votesByRoom.set(group.roomId, list)
  }
  // 표가 많은 장소를 먼저, 같으면 최근에 표가 움직인 장소를 먼저
  for (const list of votesByRoom.values()) {
    list.sort((a, b) => b.want + b.pass - (a.want + a.pass) || b.last - a.last)
  }

  // 방마다 후보(최신 장소 1 + 가장 활발한 투표 1)를 최신순으로
  const perRoom: RoomNewsItem[][] = []
  for (const room of rooms) {
    const items: RoomNewsItem[] = []
    const latestPlace = (placesByRoom.get(room.id) ?? []).slice().sort((a, b) => b.at - a.at)[0]
    if (latestPlace) {
      items.push({
        id: `place:${room.id}:${latestPlace.id}`,
        kind: 'place',
        roomId: room.id,
        roomName: room.name,
        roomEmoji: room.emoji || '👥',
        text: latestPlace.author
          ? `${latestPlace.author} 님이 「${latestPlace.title}」${objectParticle(latestPlace.title)} 새로 담았어요`
          : `「${latestPlace.title}」${objectParticle(latestPlace.title)} 새로 담겼어요`,
        when: formatNewsWhen(latestPlace.iso, now),
        at: latestPlace.iso,
        placeId: latestPlace.id,
      })
    }
    const bestVote = (votesByRoom.get(room.id) ?? [])[0]
    if (bestVote) {
      const title = titleById.get(bestVote.placeId) ?? '공유방 장소'
      const bits: string[] = []
      if (bestVote.want > 0) bits.push(`가고 싶어요 ${bestVote.want}`)
      if (bestVote.pass > 0) bits.push(`패스 ${bestVote.pass}`)
      const iso = new Date(bestVote.last).toISOString()
      items.push({
        id: `vote:${room.id}:${bestVote.placeId}`,
        kind: 'vote',
        roomId: room.id,
        roomName: room.name,
        roomEmoji: room.emoji || '👥',
        text: `「${title}」 여기 갈래? 투표 · ${bits.join(' · ')}`,
        when: formatNewsWhen(iso, now),
        at: iso,
        placeId: bestVote.placeId,
      })
    }
    if (items.length > 0) {
      items.sort((a, b) => b.at.localeCompare(a.at))
      perRoom.push(items)
    }
  }

  // 방마다 가장 최근 소식을 하나씩(최신순) → 다시 두 번째 소식을 돌아가며 골라 최대 3줄
  perRoom.sort((a, b) => b[0].at.localeCompare(a[0].at))
  const picked: RoomNewsItem[] = []
  for (let round = 0; round < 2 && picked.length < ROOM_NEWS_MAX_ITEMS; round += 1) {
    for (const items of perRoom) {
      if (picked.length >= ROOM_NEWS_MAX_ITEMS) break
      if (items[round]) picked.push(items[round])
    }
  }
  return picked.sort((a, b) => b.at.localeCompare(a.at))
}

/** 참여 중인 공유방들의 새 소식을 불러온다 (실패하면 호출한 쪽에서 조용히 숨긴다) */
export async function fetchRoomNews(rooms: Room[]): Promise<RoomNewsItem[]> {
  if (!supabase || rooms.length === 0) return []
  const roomIds = rooms.map((room) => room.id)
  const [placesRes, votesRes] = await Promise.all([
    supabase
      .from('places')
      .select('id, room_id, title, author_name, created_at')
      .in('room_id', roomIds)
      .order('created_at', { ascending: false })
      .limit(80),
    supabase
      .from('place_votes')
      .select('place_id, room_id, user_name, vote, updated_at')
      .in('room_id', roomIds)
      .order('updated_at', { ascending: false })
      .limit(150),
  ])
  if (placesRes.error) throw new Error(placesRes.error.message)
  if (votesRes.error) throw new Error(votesRes.error.message)
  const places = ((placesRes.data ?? []) as PlaceRowLite[]).slice()
  const votes = (votesRes.data ?? []) as VoteRowLite[]
  // 투표한 장소가 최근 장소 80개 밖이면 이름만 따로 읽어 온다
  const knownIds = new Set(places.map((row) => text(row.id)).filter(Boolean))
  const missing = Array.from(
    new Set(votes.map((row) => text(row.place_id)).filter((id) => id && !knownIds.has(id))),
  )
  if (missing.length > 0) {
    try {
      const { data } = await supabase.from('places').select('id, title').in('id', missing)
      if (Array.isArray(data)) places.push(...(data as PlaceRowLite[]))
    } catch {
      // 이름을 못 찾으면 '공유방 장소'로 보여 준다
    }
  }
  return buildRoomNews(rooms, places, votes)
}
