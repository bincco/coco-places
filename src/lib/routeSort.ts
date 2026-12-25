import type { LatLng } from './geo'
import { haversineMeters } from './geo'

/**
 * 코코플레이스 — 나들이 코스 최단 동선 정렬
 *
 * · 하버사인 직선거리 기반 Nearest-Neighbor(가장 가까운 곳부터) → 2-opt(구간을 뒤집어 더 짧으면 채택)로
 *   코스 안 장소 순서를 가장 짧은 동선으로 재배열한다.
 * · 기준(startMode): 'first' = 첫 번째 장소에서 출발(첫 장소 고정) · 'current' = 현재 위치에서 출발.
 * · 좌표가 없는 장소는 순서를 바꾸지 않고 맨 뒤에 그대로 둔다.
 */

export interface SortableStop {
  lat: number | null
  lng: number | null
}

export interface RouteSortOptions {
  /** 'first': 첫 번째 장소 출발 · 'current': 현재 위치 출발 */
  startMode: 'first' | 'current'
  /** startMode 'current' 일 때 출발 좌표(현재 위치) */
  currentPos?: LatLng | null
}

export interface RouteSortResult<T> {
  /** 정렬된 장소 순서 */
  stops: T[]
  /** 정렬 전 총 직선 이동 거리(m) */
  beforeMeters: number
  /** 정렬 후 총 직선 이동 거리(m) */
  afterMeters: number
  /** 동선에 포함된 좌표 있는 장소 수 */
  optimizedCount: number
  /** 좌표가 없어 맨 뒤에 남긴 장소 수 */
  skippedCount: number
}

function hasPoint<T extends SortableStop>(stop: T): stop is T & { lat: number; lng: number } {
  return (
    typeof stop.lat === 'number' &&
    Number.isFinite(stop.lat) &&
    typeof stop.lng === 'number' &&
    Number.isFinite(stop.lng)
  )
}

/** 순서대로 이어 갈 때의 총 직선거리. start 가 있으면 출발점 → 첫 장소 구간도 포함한다 */
export function pathMeters(points: LatLng[], start: LatLng | null): number {
  let total = 0
  let prev: LatLng | null = start
  for (const point of points) {
    if (prev) total += haversineMeters(prev, point)
    prev = point
  }
  return total
}

/** 가장 가까운 곳부터 이어 가는 Nearest-Neighbor 순서 (인덱스 배열) */
function nearestNeighborOrder(coords: LatLng[], anchor: LatLng | null, fixedFirstIndex: number | null): number[] {
  const n = coords.length
  const used = new Array<boolean>(n).fill(false)
  const order: number[] = []

  if (fixedFirstIndex !== null) {
    order.push(fixedFirstIndex)
    used[fixedFirstIndex] = true
  } else {
    // 현재 위치 출발: 현재 위치에서 가장 가까운 장소부터
    let best = 0
    let bestDist = Number.POSITIVE_INFINITY
    for (let i = 0; i < n; i += 1) {
      const d = anchor ? haversineMeters(anchor, coords[i]) : 0
      if (d < bestDist) {
        bestDist = d
        best = i
      }
    }
    order.push(best)
    used[best] = true
  }

  while (order.length < n) {
    const cur = coords[order[order.length - 1]]
    let best = -1
    let bestDist = Number.POSITIVE_INFINITY
    for (let i = 0; i < n; i += 1) {
      if (used[i]) continue
      const d = haversineMeters(cur, coords[i])
      if (d < bestDist) {
        bestDist = d
        best = i
      }
    }
    if (best < 0) break
    order.push(best)
    used[best] = true
  }
  return order
}

function reverseRange(order: number[], from: number, to: number): void {
  let i = from
  let j = to
  while (i < j) {
    const tmp = order[i]
    order[i] = order[j]
    order[j] = tmp
    i += 1
    j -= 1
  }
}

/**
 * 2-opt 개선 — 경로에서 닫힌 구간 [i..j]를 뒤집었을 때 이웃 구간 두 개의 거리 합이 줄면 뒤집는다.
 * fixedFirstIndex 가 있으면 그 장소는 맨 앞에 고정한다.
 */
function twoOptImprove(
  initial: number[],
  coords: LatLng[],
  anchor: LatLng | null,
  fixedFirstIndex: number | null,
): number[] {
  const order = initial.slice()
  const n = order.length
  if (n < 3) return order

  const dist = (a: LatLng, b: LatLng) => haversineMeters(a, b)
  // 시작(anchor) → order[j] 또는 order[i] → order[j] 구간 거리
  const edge = (i: number, j: number): number => {
    if (i < 0) return anchor ? dist(anchor, coords[order[j]]) : 0
    return dist(coords[order[i]], coords[order[j]])
  }

  const startI = fixedFirstIndex !== null ? 1 : 0
  let improved = true
  let guard = 0
  while (improved && guard < 60) {
    improved = false
    guard += 1
    for (let i = startI; i < n - 1; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const before = edge(i - 1, i) + (j + 1 < n ? edge(j, j + 1) : 0)
        const after = edge(i - 1, j) + (j + 1 < n ? edge(i, j + 1) : 0)
        if (after + 1e-6 < before) {
          reverseRange(order, i, j)
          improved = true
        }
      }
    }
  }
  return order
}

/**
 * 코스 장소 순서를 최단 동선으로 정렬한다.
 * 정렬 결과가 원래 순서보다 길면(드묾) 원래 순서를 그대로 돌려준다.
 */
export function optimizeStopOrder<T extends SortableStop>(stops: T[], options: RouteSortOptions): RouteSortResult<T> {
  const points = stops.filter(hasPoint)
  const others = stops.filter((stop) => !hasPoint(stop))
  const coords: LatLng[] = points.map((p) => ({ lat: p.lat, lng: p.lng }))
  const n = coords.length

  const startForDistance = options.startMode === 'current' ? options.currentPos ?? null : null
  const originalStops = stops.slice()
  const beforeMeters = pathMeters(coords, startForDistance)

  if (n < 2) {
    return {
      stops: originalStops,
      beforeMeters,
      afterMeters: beforeMeters,
      optimizedCount: n,
      skippedCount: others.length,
    }
  }

  const fixedFirst = options.startMode === 'first' ? 0 : null
  const anchor = options.startMode === 'current' ? options.currentPos ?? null : null
  const nnOrder = nearestNeighborOrder(coords, anchor, fixedFirst)
  const improvedOrder = twoOptImprove(nnOrder, coords, anchor, fixedFirst)
  const orderedPoints = improvedOrder.map((index) => coords[index])
  const afterMeters = pathMeters(orderedPoints, startForDistance)

  // 개선 결과가 원래 순서보다 길면 원래 순서 유지
  if (afterMeters > beforeMeters + 1e-6) {
    return {
      stops: originalStops,
      beforeMeters,
      afterMeters: beforeMeters,
      optimizedCount: n,
      skippedCount: others.length,
    }
  }

  const orderedPointsStops = improvedOrder.map((index) => points[index])
  return {
    stops: [...orderedPointsStops, ...others],
    beforeMeters,
    afterMeters,
    optimizedCount: n,
    skippedCount: others.length,
  }
}
