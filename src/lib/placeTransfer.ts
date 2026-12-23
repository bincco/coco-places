import type { Place } from '../types'
import { newPlaceId } from './storage'
import { normalizeTags } from './tags'
import { inferRegionFromAddress } from './kakao'

/**
 * 코코플레이스 — 장소 전달(복사) 도우미
 *
 * 내 장소 ↔ 공유방 사이에서 장소를 옮길 때 원본은 그대로 두고 새 id 로 복사본을 만든다.
 * 사진(image_url)·메모·태그·주소·좌표·전화번호·홈페이지는 그대로 가져가되,
 * 방문 기록·또 갈래·투표는 새 맥락에 맞게 비워 가볼 곳(wish)으로 시작한다.
 */

export interface PlaceCopyTarget {
  /** null 이면 내 장소(개인), 값이 있으면 그 공유방 id */
  roomId: string | null
  /** 공유방에 담을 때 작성자 계정 id */
  userId?: string | null
  /** 공유방에 담을 때 표시 이름 (places.author_name) */
  authorName?: string | null
}

/** 대상(내 장소 또는 공유방)에 담을 장소 복사본을 만든다 */
export function copyPlaceToTarget(source: Place, target: PlaceCopyTarget, now: Date = new Date()): Place {
  const iso = now.toISOString()
  const copy: Place = {
    id: newPlaceId(),
    title: source.title,
    summary: source.summary ?? '',
    region: source.region ?? '',
    category: source.category?.trim() || '기타',
    status: 'wish',
    visited_at: null,
    memo: source.memo ?? '',
    url: source.url ?? '',
    map_url: source.map_url ?? '',
    phone: source.phone ?? '',
    image_url: source.image_url ?? '',
    lat: typeof source.lat === 'number' && Number.isFinite(source.lat) ? source.lat : null,
    lng: typeof source.lng === 'number' && Number.isFinite(source.lng) ? source.lng : null,
    pin_rotation:
      typeof source.pin_rotation === 'number' && Number.isFinite(source.pin_rotation) ? source.pin_rotation : 0,
    created_at: iso,
    updated_at: iso,
    revisit: false,
    tags: [...normalizeTags(source.tags)],
    visit_logs: [],
  }
  if (target.roomId) {
    copy.room_id = target.roomId
    copy.user_id = target.userId ?? null
    copy.author_name = target.authorName ?? null
  } else {
    copy.room_id = null
    copy.author_name = null
  }
  return copy
}

function normText(value: string): string {
  return (value ?? '').replace(/\s+/g, '').toLowerCase()
}

function regionKey(region: string): string {
  const raw = (region ?? '').trim()
  if (!raw) return ''
  return normText(inferRegionFromAddress(raw) || raw)
}

/** 같은 장소인지 — 이름+지역이 같거나, 지도 링크가 같거나, 좌표가 아주 가까우면(±0.0002°) 같은 곳으로 본다 */
export function isSamePlace(existing: Place, source: Place): boolean {
  const titleA = normText(source.title)
  const titleB = normText(existing.title)
  if (titleA && titleA === titleB && regionKey(existing.region) === regionKey(source.region)) return true
  const mapA = (source.map_url ?? '').trim()
  const mapB = (existing.map_url ?? '').trim()
  if (mapA && mapA === mapB) return true
  if (
    typeof source.lat === 'number' &&
    typeof source.lng === 'number' &&
    typeof existing.lat === 'number' &&
    typeof existing.lng === 'number'
  ) {
    return Math.abs(existing.lat - source.lat) < 0.0002 && Math.abs(existing.lng - source.lng) < 0.0002
  }
  return false
}

/** 목록에서 같은 장소를 찾는다 — 없으면 null */
export function findSamePlace(list: Place[], source: Place): Place | null {
  for (const place of list) {
    if (isSamePlace(place, source)) return place
  }
  return null
}
