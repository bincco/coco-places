import type { Place } from '../types'

/**
 * 장소 표시 순서 — 항상 `가볼 곳(status !== 'visited')`이 위, `다녀온 곳(status === 'visited')`이 아래.
 * 각 그룹 안의 사용자 지정 순서는 그대로 유지한다(안정 분할).
 */
export function groupPlacesByStatus(places: Place[]): Place[] {
  const wish: Place[] = []
  const visited: Place[] = []
  for (const place of places) {
    if (place.status === 'visited') visited.push(place)
    else wish.push(place)
  }
  return wish.concat(visited)
}
