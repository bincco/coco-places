import { supabase } from './supabase'
import type { PlaceVote, VoteKind } from '../types'

/**
 * 코코플레이스 — 모임원 `여기 갈래?` 투표 (public.place_votes)
 *
 * · 한 사람이 한 장소에 `want`(가고 싶어요 👍) 또는 `pass`(패스 🤔) 한 표
 * · 같은 버튼을 다시 누르면 표를 지우고(취소), 반대 버튼을 누르면 vote만 바꾼다
 * · RLS: 그 공유방 멤버만 조회, 본인 표만 쓰기·수정·취소
 */

/** 장소 하나의 투표 집계 — 카드·리스트·상세 창이 함께 쓴다 */
export interface VoteStats {
  want: number
  pass: number
  wantNames: string[]
  passNames: string[]
  /** 내가 누른 표 (없으면 null) */
  myVote: VoteKind | null
}

/** 아직 표가 없는 장소에도 공유방에서는 투표 버튼(0표)을 보여 주기 위한 기본값 */
export const EMPTY_VOTE_STATS: VoteStats = {
  want: 0,
  pass: 0,
  wantNames: [],
  passNames: [],
  myVote: null,
}

interface VoteRow {
  id?: string
  place_id?: unknown
  room_id?: unknown
  user_id?: unknown
  user_name?: unknown
  vote?: unknown
  updated_at?: unknown
}

function normalizeVoteRow(raw: VoteRow | null | undefined): PlaceVote | null {
  if (!raw || typeof raw !== 'object') return null
  const placeId = typeof raw.place_id === 'string' ? raw.place_id.trim() : ''
  const roomId = typeof raw.room_id === 'string' ? raw.room_id.trim() : ''
  const userId = typeof raw.user_id === 'string' ? raw.user_id.trim() : ''
  const vote = raw.vote === 'want' || raw.vote === 'pass' ? raw.vote : null
  if (!placeId || !roomId || !userId || !vote) return null
  return {
    id: typeof raw.id === 'string' ? raw.id : undefined,
    place_id: placeId,
    room_id: roomId,
    user_id: userId,
    user_name: typeof raw.user_name === 'string' && raw.user_name.trim() ? raw.user_name.trim() : '모임원',
    vote,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : undefined,
  }
}

/** 공유방 하나의 투표 전체 */
export async function fetchRoomVotes(roomId: string): Promise<PlaceVote[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('place_votes')
    .select('id, place_id, room_id, user_id, user_name, vote, updated_at')
    .eq('room_id', roomId)
    .order('updated_at', { ascending: true })
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as VoteRow[]
  return rows.map((row) => normalizeVoteRow(row)).filter((v): v is PlaceVote => v !== null)
}

/** 내 표를 넣거나 바꾼다 — (place_id, user_id) 가 같으면 vote·user_name·updated_at 만 덮어쓴다 */
export async function upsertVote(vote: PlaceVote): Promise<void> {
  if (!supabase) throw new Error('로그인이 필요해요.')
  const { error } = await supabase.from('place_votes').upsert(
    {
      place_id: vote.place_id,
      room_id: vote.room_id,
      user_id: vote.user_id,
      user_name: vote.user_name,
      vote: vote.vote,
      updated_at: vote.updated_at ?? new Date().toISOString(),
    },
    { onConflict: 'place_id,user_id' },
  )
  if (error) throw new Error(error.message)
}

/** 내 표 취소 — 내 행만 지운다 */
export async function deleteVote(placeId: string, userId: string): Promise<void> {
  if (!supabase) throw new Error('로그인이 필요해요.')
  const { error } = await supabase.from('place_votes').delete().eq('place_id', placeId).eq('user_id', userId)
  if (error) throw new Error(error.message)
}

/** 장소 id → 투표 집계. myUserId 를 주면 그 사람의 표를 myVote 로 채운다 */
export function buildVoteStats(votes: PlaceVote[], myUserId?: string | null): Map<string, VoteStats> {
  const map = new Map<string, VoteStats>()
  for (const v of votes) {
    let stats = map.get(v.place_id)
    if (!stats) {
      stats = { want: 0, pass: 0, wantNames: [], passNames: [], myVote: null }
      map.set(v.place_id, stats)
    }
    const name = v.user_name || '모임원'
    if (v.vote === 'want') {
      stats.want += 1
      stats.wantNames.push(name)
    } else {
      stats.pass += 1
      stats.passNames.push(name)
    }
    if (myUserId && v.user_id === myUserId) stats.myVote = v.vote
  }
  return map
}

/**
 * 공유방 투표 실시간 구독 — 다른 모임원이 표를 남기거나 바꾸면 콜백을 부른다.
 * Supabase Realtime(postgres_changes)은 RLS 를 그대로 적용해 그 방 멤버에게만 전달된다.
 */
let voteChannelSeq = 0

export function subscribeRoomVotes(roomId: string, onChange: () => void): () => void {
  const client = supabase
  if (!client) return () => {}
  try {
    const topic = `room-votes:${roomId}:${++voteChannelSeq}`
    const channel = client
      .channel(topic)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'place_votes', filter: `room_id=eq.${roomId}` },
        () => onChange(),
      )
      .subscribe()
    return () => {
      void client.removeChannel(channel)
    }
  } catch (err) {
    console.warn('[코코플레이스] 공유방 투표 실시간 구독 실패 — 탭 포커스 시 새로고침으로 동작합니다:', err)
    return () => {}
  }
}
