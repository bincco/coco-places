import type { Place, VisitLog } from '../types'
import { isPhotoRef } from './photoStore'

/**
 * 코코플레이스 — 방문 횟수(출석) 누적 · `또 갈래` 도우미
 *
 * - 처음 `wish → visited` 도장을 찍으면 오늘 날짜로 1회 방문 기록이 자동으로 생긴다.
 * - `+ 또 다녀왔어요`로 날짜·메모·사진 여러 장을 붙인 방문 기록을 쌓는다.
 * - 예전 데이터(visit_logs 없음)라도 `visited` + `visited_at` 이 있으면 1회 방문으로 자연스럽게 호환한다.
 */

export function newVisitLogId(): string {
  const c = globalThis.crypto as Crypto | undefined
  if (c && typeof c.randomUUID === 'function') return `visit-${c.randomUUID()}`
  return `visit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** 기기 시간대 기준 오늘 날짜 키 (YYYY-MM-DD) */
export function todayVisitDate(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}

/** ISO 문자열·날짜 문자열 → YYYY-MM-DD (기기 시간대) */
export function visitDateKey(value: string | null | undefined): string {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : ''
  return todayVisitDate(d)
}

/** YYYY-MM-DD → 그날 정오의 ISO 문자열 (방문일 visited_at 저장용) */
export function visitDateToIso(dateKey: string, fallback: Date = new Date()): string {
  const key = visitDateKey(dateKey)
  if (key) {
    const d = new Date(`${key}T12:00:00`)
    if (!Number.isNaN(d.getTime())) return d.toISOString()
  }
  return fallback.toISOString()
}

/** 화면 표시용 `2026. 12. 21.` */
export function formatVisitDay(dateKey: string): string {
  const key = visitDateKey(dateKey)
  if (!key) return ''
  const [y, m, d] = key.split('-')
  if (!y || !m || !d) return key
  return `${y}. ${Number(m)}. ${Number(d)}.`
}

function cleanPhotos(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  const out: string[] = []
  for (const item of input) {
    if (typeof item !== 'string') continue
    const src = item.trim()
    if (!src) continue
    // 방문 사진은 압축된 data URL · http(s) 이미지 주소 · IndexedDB 참조 키(idb:…)만 허용
    if (!/^data:image\//i.test(src) && !/^https?:\/\//i.test(src) && !isPhotoRef(src)) continue
    if (!out.includes(src)) out.push(src)
    if (out.length >= 12) break
  }
  return out
}

/** 저장·원격·백업에서 들어온 방문 기록 배열을 안전하게 정리한다 */
export function normalizeVisitLogs(input: unknown): VisitLog[] {
  if (!Array.isArray(input)) return []
  const out: VisitLog[] = []
  const seenIds = new Set<string>()
  for (const item of input) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const raw = item as Partial<VisitLog> & { date?: unknown; memo?: unknown; photos?: unknown }
    const date = visitDateKey(typeof raw.date === 'string' ? raw.date : '')
    if (!date) continue
    let id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : newVisitLogId()
    if (seenIds.has(id)) id = newVisitLogId()
    seenIds.add(id)
    const memo = typeof raw.memo === 'string' ? raw.memo.trim().slice(0, 500) : ''
    const photos = cleanPhotos(raw.photos)
    const log: VisitLog = { id, date }
    if (memo) log.memo = memo
    if (photos.length > 0) log.photos = photos
    out.push(log)
    if (out.length >= 200) break
  }
  return out
}

/** 새 방문 기록 한 건 만들기 */
export function makeVisitLog(input: { date?: string | null; memo?: string; photos?: string[] } = {}): VisitLog {
  const date = visitDateKey(input.date ?? '') || todayVisitDate()
  const log: VisitLog = { id: newVisitLogId(), date }
  const memo = (input.memo ?? '').trim().slice(0, 500)
  if (memo) log.memo = memo
  const photos = cleanPhotos(input.photos)
  if (photos.length > 0) log.photos = photos
  return log
}

type VisitSource = Pick<Place, 'id' | 'status' | 'visited_at' | 'visit_logs'>

/**
 * 방문 기록 목록 — 저장된 기록이 없어도 `visited` + `visited_at` 이면 1회 방문으로 호환한다.
 * (구버전 데이터·다른 기기에서 예전에 체크한 장소도 `1회 방문` 으로 보이게)
 */
export function ensureVisitLogs(place: VisitSource): VisitLog[] {
  const logs = normalizeVisitLogs(place.visit_logs)
  if (logs.length > 0) return logs
  if (place.status === 'visited') {
    const date = visitDateKey(place.visited_at) || todayVisitDate()
    return [{ id: `legacy-${place.id}`, date }]
  }
  return []
}

/** 누적 방문 횟수 (방문 완료가 아니면 0) */
export function visitCount(place: VisitSource): number {
  if (place.status !== 'visited') return 0
  return Math.max(1, ensureVisitLogs(place).length)
}

/** 카드·앨범 배지 문구 — 1회는 `2026. 12. 21. 방문`, 2회 이상은 `3번째 방문` */
export function visitBadgeLabel(place: VisitSource): string {
  const count = visitCount(place)
  if (count <= 0) return ''
  if (count >= 2) return `${count}번째 방문`
  const logs = ensureVisitLogs(place)
  const day = formatVisitDay(logs[0]?.date ?? visitDateKey(place.visited_at))
  return day ? `${day} 방문` : '방문함'
}

/** 방문 기록을 최신순으로 + 회차(1회차, 2회차…) 붙여 돌려준다 */
export function visitTimeline(place: VisitSource): Array<{ log: VisitLog; ordinal: number }> {
  const logs = ensureVisitLogs(place)
  const asc = logs
    .map((log, index) => ({ log, index }))
    .sort((a, b) => (a.log.date === b.log.date ? a.index - b.index : a.log.date < b.log.date ? -1 : 1))
  const numbered = asc.map((item, i) => ({ log: item.log, ordinal: i + 1 }))
  return numbered.reverse()
}

/** 방문 기록을 더한 새 Place 를 돌려준다 — status 는 visited, visited_at 은 가장 최근 방문일 */
export function appendVisitLog(place: Place, log: VisitLog, now: Date = new Date()): Place {
  const existing = ensureVisitLogs(place)
  const logs = [...existing, log]
  // 가장 최근 방문 날짜를 visited_at 으로 둔다 (같은 날짜면 새로 적은 기록 쪽)
  const latest = logs.reduce((acc, cur) => (cur.date >= acc.date ? cur : acc), logs[0])
  return {
    ...place,
    status: 'visited',
    visited_at: visitDateToIso(latest.date, now),
    visit_logs: logs,
    updated_at: now.toISOString(),
  }
}

/**
 * 수정 폼에서 방문일(visited_at)을 바꿨을 때 — 가장 최근 방문 기록의 날짜도 새 방문일로 옮기고
 * visited_at 을 다시 맞춘다(카드·상세·타임라인 날짜 동기화).
 * 방문 기록이 아직 없는 구버전 visited 장소면 그 날짜로 1회 기록을 만든다.
 */
export function syncVisitDate(place: Place, dateInput: string, now: Date = new Date()): Place {
  const dateKey = visitDateKey(dateInput) || todayVisitDate(now)
  const logs = ensureVisitLogs(place)
  if (logs.length === 0) {
    return {
      ...place,
      status: 'visited',
      visit_logs: [makeVisitLog({ date: dateKey })],
      visited_at: visitDateToIso(dateKey, now),
      updated_at: now.toISOString(),
    }
  }
  // 가장 최근 기록(날짜가 가장 늦은 기록, 같은 날짜면 뒤에 적은 기록)을 새 방문일로 옮긴다
  let latestIndex = 0
  logs.forEach((log, index) => {
    if (log.date >= logs[latestIndex].date) latestIndex = index
  })
  const nextLogs = logs.map((log, index) => (index === latestIndex ? { ...log, date: dateKey } : log))
  const latestDate = nextLogs.reduce((acc, log) => (log.date > acc ? log.date : acc), nextLogs[0].date)
  return {
    ...place,
    status: 'visited',
    visit_logs: nextLogs,
    visited_at: visitDateToIso(latestDate, now),
    updated_at: now.toISOString(),
  }
}

/**
 * 방문 기록 한 건을 삭제한다.
 * 남은 기록이 있으면 가장 최근 기록 날짜로 visited_at 을 맞추고,
 * 남은 기록이 없으면 미방문(wish) 상태로 되돌린다.
 */
export function removeVisitLog(place: Place, logId: string, now: Date = new Date()): Place {
  const logs = ensureVisitLogs(place).filter((log) => log.id !== logId)
  if (logs.length === 0) {
    return { ...place, status: 'wish', visited_at: null, visit_logs: [], updated_at: now.toISOString() }
  }
  const latestDate = logs.reduce((acc, log) => (log.date > acc ? log.date : acc), logs[0].date)
  return {
    ...place,
    status: 'visited',
    visit_logs: logs,
    visited_at: visitDateToIso(latestDate, now),
    updated_at: now.toISOString(),
  }
}

/** 방문 사진 한 장 삭제 */
export function removeVisitPhoto(place: Place, logId: string, photoIndex: number, now: Date = new Date()): Place {
  const logs = ensureVisitLogs(place).map((log) => {
    if (log.id !== logId) return log
    const photos = (log.photos ?? []).filter((_, i) => i !== photoIndex)
    const next: VisitLog = { ...log }
    if (photos.length > 0) next.photos = photos
    else delete next.photos
    return next
  })
  return { ...place, visit_logs: logs, updated_at: now.toISOString() }
}
