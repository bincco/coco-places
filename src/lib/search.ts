import type { Place } from '../types'

/**
 * 모아보기·포토맵 공통 장소 검색.
 * 검색 범위는 두 화면 모두 「장소명 · 지역 · 메모」로 통일한다.
 * (한 줄 요약 summary·카테고리 category 는 검색 대상에서 뺀다)
 */
export const PLACE_SEARCH_PLACEHOLDER = '장소명 · 지역 · 메모 검색'

export function matchesPlaceSearch(place: Pick<Place, 'title' | 'region' | 'memo'>, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const haystack = [place.title, place.region, place.memo].join(' ').toLowerCase()
  return haystack.includes(q)
}
