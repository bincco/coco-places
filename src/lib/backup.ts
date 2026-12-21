import type { Place } from '../types'
import { normalizePlace } from './storage'

/**
 * 비로그인용 데이터 백업·복원 —
 * 로컬 저장(coco_place_v1)의 내 장소를 JSON 파일로 내보내고, 다른 기기에서 불러와 안전하게 합친다.
 * 백업 파일에는 장소 데이터만 담는다(API 키·계정 정보·공유방 정보 없음).
 */

export const BACKUP_APP_ID = 'coco-place'
export const BACKUP_VERSION = 1
/** 한 번에 불러올 수 있는 최대 장소 수 — 너무 큰 파일로 화면이 멈추지 않게 */
export const BACKUP_MAX_PLACES = 5000
/** 텍스트 파일 최대 크기(약 60MB) — data URL 사진이 들어간 백업도 넉넉히 수용 */
const BACKUP_MAX_TEXT_LENGTH = 60_000_000

export interface BackupFile {
  app: typeof BACKUP_APP_ID
  version: number
  exported_at: string
  count: number
  places: Place[]
}

export interface BackupImportResult {
  ok: boolean
  message: string
  added?: number
  skipped?: number
  invalid?: number
}

type BackupParseResult = { ok: true; entries: Place[]; invalid: number } | { ok: false; error: string }

function personalCopy(place: Place): Place {
  // 백업은 내 개인 장소만 담는다 — 공유방 필드가 섞이면 다른 계정/방으로 옮겨갈 때 문제가 된다
  return { ...place, room_id: null, author_name: null, user_id: null }
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** 파일 이름에 쓸 오늘 날짜(YYYY-MM-DD, 기기 시간대 기준) */
export function backupDateStamp(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}

export function backupFileName(now: Date = new Date()): string {
  return `coco-place-backup-${backupDateStamp(now)}.json`
}

/** 내보내기용 백업 객체 */
export function buildBackup(places: Place[], now: Date = new Date()): BackupFile {
  const personal = places.map(personalCopy)
  return {
    app: BACKUP_APP_ID,
    version: BACKUP_VERSION,
    exported_at: now.toISOString(),
    count: personal.length,
    places: personal,
  }
}

/** JSON 문자열 → 검증된 장소 목록. 백업 파일({places:[…]})과 예전 로컬 저장 배열([…])을 모두 받는다 */
export function parseBackupText(text: string): BackupParseResult {
  const raw = (text ?? '').trim()
  if (!raw) return { ok: false, error: '파일이 비어 있어요.' }
  if (raw.length > BACKUP_MAX_TEXT_LENGTH) {
    return { ok: false, error: '파일이 너무 커서 불러올 수 없어요. (60MB 이하)' }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, error: 'JSON 형식이 올바르지 않아요. 코코플레이스에서 내보낸 파일을 골라 주세요.' }
  }

  let list: unknown[] | null = null
  if (Array.isArray(parsed)) {
    list = parsed
  } else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { places?: unknown }).places)) {
    const obj = parsed as { app?: unknown; places: unknown[] }
    if (obj.app !== undefined && obj.app !== BACKUP_APP_ID) {
      return { ok: false, error: '코코플레이스 백업 파일이 아니에요.' }
    }
    list = obj.places
  }
  if (!list) {
    return { ok: false, error: '코코플레이스 백업 파일이 아니에요. (장소 목록이 없어요)' }
  }
  if (list.length > BACKUP_MAX_PLACES) {
    return {
      ok: false,
      error: `한 번에 불러올 수 있는 장소는 ${BACKUP_MAX_PLACES.toLocaleString('ko-KR')}곳까지예요.`,
    }
  }

  const seen = new Set<string>()
  const entries: Place[] = []
  let invalid = 0
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      invalid += 1
      continue
    }
    const normalized = normalizePlace(item as Partial<Place>)
    if (!normalized) {
      invalid += 1
      continue
    }
    if (seen.has(normalized.id)) {
      // 같은 파일 안에 같은 id 가 두 번 있으면 첫 번째만 쓴다
      invalid += 1
      continue
    }
    seen.add(normalized.id)
    entries.push(personalCopy(normalized))
  }

  if (entries.length === 0) {
    return {
      ok: false,
      error: invalid > 0 ? '가져올 수 있는 장소가 없어요. 파일 내용을 확인해 주세요.' : '파일에 저장된 장소가 없어요.',
    }
  }
  return { ok: true, entries, invalid }
}

export interface BackupMergeResult {
  places: Place[]
  added: number
  skipped: number
}

/** 기존 장소와 합친다 — 이미 있는 id 는 덮어쓰지 않고 건너뛴다(중복 id 방지) */
export function mergeBackupPlaces(existing: Place[], entries: Place[]): BackupMergeResult {
  const ids = new Set(existing.map((p) => p.id))
  const added: Place[] = []
  let skipped = 0
  for (const entry of entries) {
    if (ids.has(entry.id)) {
      skipped += 1
      continue
    }
    ids.add(entry.id)
    added.push(entry)
  }
  return { places: [...existing, ...added], added: added.length, skipped }
}

/** 브라우저에서 백업 JSON 파일을 내려받는다 */
export function downloadBackupFile(places: Place[], now: Date = new Date()): { filename: string; count: number } {
  const backup = buildBackup(places, now)
  const filename = backupFileName(now)
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
  return { filename, count: backup.count }
}
