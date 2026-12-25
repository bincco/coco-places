import type { Course, CourseStop, Place } from '../types'
import { buildMapChoices } from './mapLinks'
import type { MapTarget } from './mapLinks'
import { formatDistance, haversineMeters } from './geo'

/**
 * 코코플레이스 — 저장한 곳 `나들이 코스` 묶기
 *
 * · 로그인 전에는 localStorage(coco_place_courses_v1)에, 로그인하면 Supabase public.courses 에도 저장한다.
 * · stops 는 순서 배열 [{ place_id, title, region, lat, lng, map_url, memo }] — 장소가 나중에 바뀌거나
 *   지워져도 코스가 깨지지 않도록 당시 이름·좌표를 스냅샷으로 함께 담는다.
 */

export const COURSE_STORAGE_KEY = 'coco_place_courses_v1'
/** 코스 한 곳 메모 최대 길이 */
const MAX_STOP_MEMO = 80
/** 코스 제목 최대 길이 */
const MAX_TITLE = 60

export function newCourseId(): string {
  const c = globalThis.crypto as Crypto | undefined
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  // uuid 형식 대체값 (public.courses.id uuid)
  const hex = '0123456789abcdef'
  let out = ''
  for (let i = 0; i < 36; i += 1) {
    if (i === 8 || i === 13 || i === 18 || i === 23) out += '-'
    else if (i === 14) out += '4'
    else if (i === 19) out += hex[(Math.random() * 4 | 0) + 8]
    else out += hex[(Math.random() * 16) | 0]
  }
  return out
}

function str(value: unknown, max = 200): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function coord(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null
}

export function normalizeCourseStop(raw: unknown): CourseStop | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const placeId = str(r.place_id, 120)
  const title = str(r.title, 120)
  if (!placeId && !title) return null
  return {
    place_id: placeId,
    title: title || '이름 없는 장소',
    region: str(r.region, 120),
    lat: coord(r.lat, -90, 90),
    lng: coord(r.lng, -180, 180),
    map_url: str(r.map_url, 500),
    memo: str(r.memo, MAX_STOP_MEMO),
  }
}

export function normalizeCourse(raw: unknown): Course | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const id = str(r.id, 80)
  const title = str(r.title, MAX_TITLE)
  if (!id || !title) return null
  const stopsRaw = Array.isArray(r.stops) ? r.stops : []
  const stops = stopsRaw.map((s) => normalizeCourseStop(s)).filter((s): s is CourseStop => s !== null)
  const rawDate = str(r.course_date, 10)
  const courseDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null
  const now = new Date().toISOString()
  return {
    id,
    user_id: typeof r.user_id === 'string' ? r.user_id : null,
    room_id: typeof r.room_id === 'string' && r.room_id.trim() ? r.room_id.trim() : null,
    title,
    course_date: courseDate,
    stops,
    created_at: str(r.created_at, 40) || now,
    updated_at: str(r.updated_at, 40) || now,
  }
}

/** localStorage 에 저장된 코스 목록 (비로그인 사용자 포함) */
export function loadLocalCourses(): Course[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(COURSE_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.map((item) => normalizeCourse(item)).filter((c): c is Course => c !== null)
  } catch {
    return []
  }
}

export function saveLocalCourses(courses: Course[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(COURSE_STORAGE_KEY, JSON.stringify(courses))
  } catch {
    // 저장 공간이 막혀 있어도 메모리 상태로는 동작한다
  }
}

/** 코스에서 꺼낸 장소 하나 (지금 목록의 최신 정보 우선, 없으면 코스에 담긴 스냅샷) */
export interface ResolvedStop {
  stop: CourseStop
  place: Place | null
  placeId: string
  title: string
  region: string
  lat: number | null
  lng: number | null
  memo: string
  /** 각 장소 지도 열기 링크 (카카오맵 — map_url 이 있으면 그것) */
  mapHref: string
}

export function stopMapHref(input: {
  title: string
  region?: string
  map_url?: string
  lat: number | null
  lng: number | null
}): string {
  const target: MapTarget = {
    title: input.title,
    region: input.region ?? '',
    map_url: input.map_url ?? '',
    url: '',
    lat: input.lat,
    lng: input.lng,
  }
  return buildMapChoices(target)[0]?.href ?? ''
}

/** 저장한 장소 → 코스에 담을 스탑 스냅샷 */
export function placeToStop(place: Place, memo = ''): CourseStop {
  return {
    place_id: place.id,
    title: place.title.trim() || '이름 없는 장소',
    region: place.region ?? '',
    lat: typeof place.lat === 'number' && Number.isFinite(place.lat) ? place.lat : null,
    lng: typeof place.lng === 'number' && Number.isFinite(place.lng) ? place.lng : null,
    map_url: place.map_url ?? '',
    memo: memo.slice(0, MAX_STOP_MEMO),
  }
}

export function resolveCourseStops(course: Course, places: Place[]): ResolvedStop[] {
  const byId = new Map(places.map((p) => [p.id, p]))
  return course.stops.map((stop) => {
    const live = stop.place_id ? byId.get(stop.place_id) ?? null : null
    const title = live?.title?.trim() || stop.title || '이름 없는 장소'
    const region = live?.region ?? stop.region ?? ''
    const lat = live && typeof live.lat === 'number' && Number.isFinite(live.lat) ? live.lat : stop.lat
    const lng = live && typeof live.lng === 'number' && Number.isFinite(live.lng) ? live.lng : stop.lng
    const mapUrl = live?.map_url ?? stop.map_url ?? ''
    return {
      stop,
      place: live,
      placeId: stop.place_id,
      title,
      region,
      lat,
      lng,
      memo: (stop.memo ?? '').trim(),
      mapHref: stopMapHref({ title, region, map_url: mapUrl, lat, lng }),
    }
  })
}

/** 연속한 두 장소 사이의 직선거리(m). 둘 중 하나라도 좌표가 없으면 null */
export interface CourseLeg {
  from: number
  to: number
  meters: number | null
}

export function courseLegs(stops: ResolvedStop[]): CourseLeg[] {
  const legs: CourseLeg[] = []
  for (let i = 0; i < stops.length - 1; i += 1) {
    const a = stops[i]
    const b = stops[i + 1]
    let meters: number | null = null
    if (a.lat !== null && a.lng !== null && b.lat !== null && b.lng !== null) {
      meters = haversineMeters({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng })
    }
    legs.push({ from: i, to: i + 1, meters })
  }
  return legs
}

/** 코스 전체 구간 거리 합계(m). 좌표가 있는 구간이 하나도 없으면 null */
export function courseTotalMeters(stops: ResolvedStop[]): number | null {
  const legs = courseLegs(stops).filter((l) => l.meters !== null)
  if (legs.length === 0) return null
  return legs.reduce((sum, leg) => sum + (leg.meters ?? 0), 0)
}

/** 'YYYY-MM-DD' → '2026. 12. 24. (목)' */
export function formatCourseDate(date: string | null | undefined): string {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return ''
  const [y, m, d] = date.split('-').map((v) => Number(v))
  const dt = new Date(y, m - 1, d)
  if (Number.isNaN(dt.getTime())) return ''
  const weekday = ['일', '월', '화', '수', '목', '금', '토'][dt.getDay()]
  return `${y}. ${m}. ${d}. (${weekday})`
}

/** 코스 요약 텍스트 — 복사·공유용 */
export function buildCourseSummaryText(course: Course, places: Place[]): string {
  const stops = resolveCourseStops(course, places)
  const legs = courseLegs(stops)
  const dateLabel = formatCourseDate(course.course_date)
  const lines: string[] = []
  lines.push(`📍 ${course.title}${dateLabel ? ` (${dateLabel})` : ''}`)
  stops.forEach((s, i) => {
    const memo = s.memo ? ` — ${s.memo}` : ''
    lines.push(`${i + 1}. ${s.title}${memo}`)
    if (s.mapHref) lines.push(`   지도: ${s.mapHref}`)
    const leg = legs[i]
    if (leg) {
      const dist = leg.meters !== null ? formatDistance(leg.meters) : '거리 미상'
      lines.push(`   ↓ ${dist}`)
    }
  })
  const total = courseTotalMeters(stops)
  const summaryBits = [`${stops.length}곳`]
  if (total !== null) summaryBits.push(`직선거리 약 ${formatDistance(total)}`)
  lines.push(summaryBits.join(' · ') + ' — 코코플레이스')
  return lines.join('\n')
}
