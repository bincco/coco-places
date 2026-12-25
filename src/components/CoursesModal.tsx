import { useEffect, useMemo, useRef, useState } from 'react'
import type { Course, CourseStop, Place, Room } from '../types'
import {
  buildCourseSummaryText,
  courseLegs,
  courseTotalMeters,
  formatCourseDate,
  placeToStop,
  resolveCourseStops,
} from '../lib/courses'
import { describeGeolocationError, formatDistance, getCurrentPosition } from '../lib/geo'
import type { LatLng } from '../lib/geo'
import type { MapTarget } from '../lib/mapLinks'
import { optimizeStopOrder } from '../lib/routeSort'
import { copyTextToClipboard, shareText } from '../lib/share'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import { NaviPicker } from './MapPicker'
import { WeatherBadge } from './WeatherBadge'
import {
  CalendarIcon,
  ClipboardIcon,
  CloseIcon,
  CourseIcon,
  NaviIcon,
  PencilIcon,
  PinIcon,
  PlusIcon,
  ShareIcon,
  TrashIcon,
} from './Icons'

/** 저장 요청 — id 가 null 이면 새 코스 */
export interface CourseSaveInput {
  id: string | null
  title: string
  course_date: string | null
  stops: CourseStop[]
}

interface CoursesModalProps {
  open: boolean
  onClose: () => void
  /** 내가 볼 수 있는 코스 (최근 수정순) */
  courses: Course[]
  /** 지금 보고 있는 목록(내 장소 또는 공유방 장소) — 새 코스에 담을 후보 */
  places: Place[]
  /** 지금 공유방이면 그 방 정보 — 새 코스를 이 방 코스로 저장한다 */
  activeRoomId: string | null
  activeRoom: Room | null
  /** 코스 배지에 쓸 내 공유방 목록 */
  rooms: Room[]
  /** 로그인 사용자 id — null 이면 비로그인(로컬 저장) 안내 */
  userId: string | null
  /** 공유방 목록의 코스 카드에서 열었을 때 바로 보여 줄 코스 id */
  focusCourseId?: string | null
  onSaveCourse: (input: CourseSaveInput) => Promise<{ ok: boolean; error?: string }>
  onDeleteCourse: (course: Course) => Promise<{ ok: boolean; error?: string }>
  /** `포토맵에서 코스 동선 보기` — 모달을 닫고 포토맵에서 숫자 핀·점선을 보여 준다 */
  onViewOnMap: (course: Course) => void
  onNotify?: (message: string) => void
}

interface Draft {
  id: string | null
  title: string
  date: string
  stops: CourseStop[]
  /** 기존 코스 편집이면 그 코스의 방 정보(읽기 전용) */
  roomId: string | null
}

/** 🧭 최단 동선 정렬 결과 — 정렬 전·후 총 직선 이동 거리 */
interface SortOutcome {
  before: number
  after: number
  skipped: number
  mode: 'first' | 'current'
}

function stopHasCoords(stop: { lat: number | null; lng: number | null }): boolean {
  return (
    typeof stop.lat === 'number' &&
    Number.isFinite(stop.lat) &&
    typeof stop.lng === 'number' &&
    Number.isFinite(stop.lng)
  )
}

function scopeLabel(course: Course, rooms: Room[]): string {
  if (!course.room_id) return '내 코스'
  const room = rooms.find((r) => r.id === course.room_id)
  return room ? `${room.emoji ? `${room.emoji} ` : ''}${room.name}` : '공유방 코스'
}

/**
 * 🗺️ `나들이 코스` 모달 — 저장한 곳을 순서(1 → 2 → 3)대로 묶고 구간 거리·지도 링크·요약 복사·포토맵 동선까지 이어 준다.
 * 목록 모드에서는 완성된 코스 카드를, 편집 모드에서는 제목·날짜·장소 고르기·↑/↓ 순서·메모 입력을 보여 준다.
 */
export function CoursesModal({
  open,
  onClose,
  courses,
  places,
  activeRoomId,
  activeRoom,
  rooms,
  userId,
  focusCourseId = null,
  onSaveCourse,
  onDeleteCourse,
  onViewOnMap,
  onNotify,
}: CoursesModalProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null)
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map())
  const [editing, setEditing] = useState<Draft | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  // 🧭 원터치 길찾기 시트 대상(코스의 각 장소)
  const [naviTarget, setNaviTarget] = useState<MapTarget | null>(null)
  // 🧭 최단 동선 정렬 — 출발 기준 선택 패널·계산 중·정렬 전/후 결과
  const [sortPanelOpen, setSortPanelOpen] = useState(false)
  const [sortBusy, setSortBusy] = useState(false)
  const [sortResult, setSortResult] = useState<SortOutcome | null>(null)

  // 모달을 열 때마다 목록 모드로 새로 시작한다
  useEffect(() => {
    if (!open) return
    setEditing(null)
    setError('')
    setSaving(false)
    setConfirmDeleteId(null)
    setNaviTarget(null)
    setSortPanelOpen(false)
    setSortBusy(false)
    setSortResult(null)
  }, [open])

  // 공유방 목록의 코스 카드에서 열었으면 그 코스가 바로 보이게 스크롤한다
  useEffect(() => {
    if (!open || editing || !focusCourseId) return
    const el = cardRefs.current.get(focusCourseId)
    if (!el) return
    const timer = window.setTimeout(() => {
      if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' })
    }, 80)
    return () => window.clearTimeout(timer)
  }, [open, editing, focusCourseId])

  useBodyScrollLock(open)
  useSwipeToDismiss(sheetRef, open, onClose)
  useVisualViewportFit(open, sheetRef)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (document.querySelector('.map-picker')) return
      if (editing) {
        setEditing(null)
        setError('')
        return
      }
      if (confirmDeleteId) {
        setConfirmDeleteId(null)
        return
      }
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, editing, confirmDeleteId, onClose])

  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  /** 편집 중인 코스에서 고를 수 있는 장소 — 지금 목록 + (목록에 없는) 코스에 담긴 스냅샷 */
  const candidates = useMemo(() => {
    if (!editing) return []
    const list: { key: string; title: string; subtitle: string; stop: CourseStop }[] = []
    const seen = new Set<string>()
    places.forEach((p) => {
      const subtitle = [p.region, p.category].map((v) => (v ?? '').trim()).filter(Boolean).join(' · ')
      list.push({ key: p.id, title: p.title || '이름 없는 장소', subtitle, stop: placeToStop(p) })
      seen.add(p.id)
    })
    editing.stops.forEach((s) => {
      if (seen.has(s.place_id)) return
      list.push({ key: s.place_id, title: s.title, subtitle: s.region || '코스에 담긴 장소', stop: { ...s } })
      seen.add(s.place_id)
    })
    return list
  }, [editing, places])

  /** 편집 중 미리보기 — 스탑별 최신 정보와 구간 거리 */
  const draftPreview = useMemo(() => {
    if (!editing) return { stops: [], legs: [], total: null as number | null }
    const pseudo: Course = {
      id: editing.id ?? 'draft',
      title: editing.title.trim() || '나들이 코스',
      course_date: editing.date || null,
      stops: editing.stops,
      created_at: '',
      updated_at: '',
    }
    const stops = resolveCourseStops(pseudo, places)
    const legs = courseLegs(stops)
    return { stops, legs, total: courseTotalMeters(stops) }
  }, [editing, places])

  if (!open) return null

  const coordStopCount = editing ? editing.stops.filter((s) => stopHasCoords(s)).length : 0

  const startNew = () => {
    setError('')
    setConfirmDeleteId(null)
    setSortPanelOpen(false)
    setSortResult(null)
    setEditing({ id: null, title: '', date: '', stops: [], roomId: activeRoomId })
  }

  const startEdit = (course: Course) => {
    setError('')
    setConfirmDeleteId(null)
    setSortPanelOpen(false)
    setSortResult(null)
    setEditing({
      id: course.id,
      title: course.title,
      date: course.course_date ?? '',
      stops: course.stops.map((s) => ({ ...s })),
      roomId: course.room_id ?? null,
    })
  }

  /** 🧭 최단 동선 정렬 — 첫 번째 장소 출발 또는 현재 위치 출발을 기준으로 NN + 2-opt 로 재배열 */
  const runCourseSort = async (mode: 'first' | 'current') => {
    if (!editing || sortBusy) return
    let currentPos: LatLng | null = null
    if (mode === 'current') {
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        onNotify?.('이 기기에서는 현재 위치를 쓸 수 없어요 — 첫 번째 장소 출발로 정렬해 보세요')
        return
      }
      setSortBusy(true)
      try {
        currentPos = await getCurrentPosition()
      } catch (err) {
        onNotify?.(describeGeolocationError(err))
        setSortBusy(false)
        return
      }
      setSortBusy(false)
    }
    const beforeStops = editing.stops
    const result = optimizeStopOrder(beforeStops, { startMode: mode, currentPos })
    setEditing((prev) => (prev ? { ...prev, stops: result.stops } : prev))
    setSortResult({
      before: result.beforeMeters,
      after: result.afterMeters,
      skipped: result.skippedCount,
      mode,
    })
    setSortPanelOpen(false)
  }

  const toggleCandidate = (stop: CourseStop) => {
    setEditing((prev) => {
      if (!prev) return prev
      const exists = prev.stops.some((s) => s.place_id === stop.place_id)
      if (exists) {
        return { ...prev, stops: prev.stops.filter((s) => s.place_id !== stop.place_id) }
      }
      return { ...prev, stops: [...prev.stops, { ...stop, memo: '' }] }
    })
    setError('')
    setSortResult(null)
  }

  const moveStop = (index: number, delta: -1 | 1) => {
    setEditing((prev) => {
      if (!prev) return prev
      const target = index + delta
      if (target < 0 || target >= prev.stops.length) return prev
      const next = prev.stops.slice()
      const tmp = next[index]
      next[index] = next[target]
      next[target] = tmp
      return { ...prev, stops: next }
    })
    setSortResult(null)
  }

  const setStopMemo = (index: number, memo: string) => {
    setEditing((prev) => {
      if (!prev) return prev
      const next = prev.stops.slice()
      next[index] = { ...next[index], memo: memo.slice(0, 80) }
      return { ...prev, stops: next }
    })
  }

  const removeStop = (index: number) => {
    setEditing((prev) => (prev ? { ...prev, stops: prev.stops.filter((_, i) => i !== index) } : prev))
    setSortResult(null)
  }

  const handleSave = async () => {
    if (!editing || saving) return
    const title = editing.title.trim()
    if (!title) {
      setError('코스 제목을 입력해 주세요. (예: 주말 나들이)')
      return
    }
    if (editing.stops.length === 0) {
      setError('코스에 넣을 장소를 하나 이상 골라 주세요.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const result = await onSaveCourse({
        id: editing.id,
        title,
        course_date: editing.date || null,
        stops: editing.stops.map((s) => ({ ...s, memo: (s.memo ?? '').trim() })),
      })
      if (result && result.ok === false) {
        setError(result.error ?? '코스를 저장하지 못했어요.')
        return
      }
      setEditing(null)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (course: Course) => {
    if (deleting) return
    setDeleting(true)
    try {
      const result = await onDeleteCourse(course)
      if (result && result.ok === false) {
        onNotify?.(result.error ?? '코스를 삭제하지 못했어요.')
        return
      }
      setConfirmDeleteId(null)
    } finally {
      setDeleting(false)
    }
  }

  const handleCopy = async (course: Course) => {
    const text = buildCourseSummaryText(course, places)
    const ok = await copyTextToClipboard(text)
    onNotify?.(ok ? '코스 요약을 복사했어요 — 원하는 곳에 붙여넣어 보세요' : '코스 요약을 복사하지 못했어요')
  }

  const handleShare = async (course: Course) => {
    const text = buildCourseSummaryText(course, places)
    const result = await shareText(`${course.title} — 나들이 코스`, text)
    if (result === 'shared') onNotify?.('코스 요약을 공유했어요')
    else if (result === 'failed') onNotify?.('공유하지 못했어요 — 요약 복사를 이용해 주세요')
    else if (result === 'unsupported') onNotify?.('이 기기에서는 공유 시트를 쓸 수 없어요 — 요약 복사를 이용해 주세요')
  }

  const editingRoom = editing?.roomId ? rooms.find((r) => r.id === editing.roomId) ?? null : null
  const newCourseScope = activeRoomId && activeRoom ? `${activeRoom.emoji ? `${activeRoom.emoji} ` : ''}${activeRoom.name} 공유방 코스` : '내 코스'

  return (
    <div
      className="modal-backdrop open"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="modal-sheet courses-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="courses-title"
        data-testid="courses-modal"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title modal-title--icon" id="courses-title">
            {editing ? <PencilIcon size={18} /> : <CourseIcon size={18} />}
            {editing ? (editing.id ? '코스 편집' : '새 나들이 코스') : '나들이 코스'}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="나들이 코스 닫기" data-testid="courses-close">
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="modal-body courses-body">
          {editing ? (
            <>
              <div className="course-form">
                <label className="course-field">
                  <span className="course-field-label">제목</span>
                  <input
                    type="text"
                    className="course-input"
                    value={editing.title}
                    onChange={(e) => {
                      setEditing((prev) => (prev ? { ...prev, title: e.target.value.slice(0, 60) } : prev))
                      setError('')
                    }}
                    placeholder="예: 주말 나들이"
                    aria-label="코스 제목"
                    data-testid="course-title-input"
                    maxLength={60}
                  />
                </label>
                <label className="course-field">
                  <span className="course-field-label">
                    <CalendarIcon size={13} /> 날짜 (선택)
                  </span>
                  <input
                    type="date"
                    className="course-input"
                    value={editing.date}
                    onChange={(e) => setEditing((prev) => (prev ? { ...prev, date: e.target.value } : prev))}
                    aria-label="코스 날짜"
                    data-testid="course-date-input"
                  />
                </label>
                <p className="course-scope-note" data-testid="course-scope-note">
                  {editing.id
                    ? editingRoom
                      ? `${editingRoom.emoji ? `${editingRoom.emoji} ` : ''}${editingRoom.name} 공유방 코스로 저장돼요`
                      : '내 코스로 저장돼요'
                    : activeRoomId
                      ? newCourseScope + '로 저장돼요'
                      : '내 코스로 저장돼요'}
                  {!userId && ' · 로그인 전에는 이 기기에만 저장돼요'}
                </p>
              </div>

              <section className="course-form-section" aria-label="저장한 장소에서 고르기">
                <div className="course-section-head">
                  <h3 className="course-section-title">저장한 장소에서 고르기</h3>
                  <span className="course-section-count" data-testid="course-selected-count">
                    {editing.stops.length}곳 선택
                  </span>
                </div>
                {candidates.length === 0 ? (
                  <p className="course-empty-hint">고를 수 있는 장소가 아직 없어요. 먼저 장소를 담아 주세요.</p>
                ) : (
                  <div className="course-candidates" role="group" aria-label="코스에 담을 장소">
                    {candidates.map((c) => {
                      const order = editing.stops.findIndex((s) => s.place_id === c.key)
                      const selected = order >= 0
                      return (
                        <button
                          key={c.key}
                          type="button"
                          className={`course-candidate${selected ? ' selected' : ''}`}
                          aria-pressed={selected}
                          data-testid={`course-place-option-${c.key}`}
                          onClick={() => toggleCandidate(c.stop)}
                        >
                          <span className="course-candidate-order" aria-hidden="true">
                            {selected ? order + 1 : '+'}
                          </span>
                          <span className="course-candidate-text">
                            <span className="course-candidate-title">{c.title}</span>
                            {c.subtitle && <span className="course-candidate-sub">{c.subtitle}</span>}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </section>

              <section className="course-form-section" aria-label="코스 순서">
                <div className="course-section-head">
                  <h3 className="course-section-title">코스 순서</h3>
                  <span className="course-section-count">
                    {draftPreview.total !== null ? `직선거리 약 ${formatDistance(draftPreview.total)}` : '↑ / ↓ 로 순서를 바꿔요'}
                  </span>
                </div>
                {editing.stops.length >= 2 && coordStopCount >= 2 && (
                  <div className="course-sort-tools" data-testid="course-sort-tools">
                    <button
                      type="button"
                      className={`course-sort-btn${sortPanelOpen ? ' open' : ''}`}
                      data-testid="course-sort-btn"
                      aria-expanded={sortPanelOpen}
                      onClick={() => setSortPanelOpen((v) => !v)}
                      disabled={sortBusy}
                    >
                      <NaviIcon size={13} /> 최단 동선 정렬
                    </button>
                    {sortPanelOpen && (
                      <div
                        className="course-sort-panel"
                        data-testid="course-sort-panel"
                        role="group"
                        aria-label="최단 동선 출발 기준 선택"
                      >
                        <span className="course-sort-panel-label">어디서 출발할까요?</span>
                        <div className="course-sort-panel-actions">
                          <button
                            type="button"
                            className="course-sort-option"
                            data-testid="course-sort-from-first"
                            onClick={() => void runCourseSort('first')}
                          >
                            <span className="course-sort-option-num" aria-hidden="true">
                              1
                            </span>{' '}
                            첫 번째 장소 출발
                          </button>
                          <button
                            type="button"
                            className="course-sort-option"
                            data-testid="course-sort-from-current"
                            onClick={() => void runCourseSort('current')}
                            disabled={sortBusy}
                          >
                            <PinIcon size={13} /> {sortBusy ? '위치 찾는 중…' : '현재 위치 출발'}
                          </button>
                        </div>
                      </div>
                    )}
                    {sortResult && (
                      <p
                        className="course-sort-result"
                        role="status"
                        data-testid="course-sort-result"
                        data-before={Math.round(sortResult.before)}
                        data-after={Math.round(sortResult.after)}
                        data-mode={sortResult.mode}
                      >
                        <NaviIcon size={13} /> 정렬 전 <strong>{formatDistance(sortResult.before)}</strong> → 정렬 후{' '}
                        <strong>{formatDistance(sortResult.after)}</strong>
                        {sortResult.after < sortResult.before
                          ? ` · ${formatDistance(sortResult.before - sortResult.after)} 줄었어요`
                          : ' · 이미 짧은 순서예요'}
                        {sortResult.skipped > 0 ? ` · 좌표 없는 ${sortResult.skipped}곳은 맨 뒤에 둬요` : ''}
                      </p>
                    )}
                  </div>
                )}
                {editing.stops.length === 0 ? (
                  <p className="course-empty-hint">위에서 장소를 고르면 1 → 2 → 3 순서로 여기에 쌓여요.</p>
                ) : (
                  <ol className="course-stop-editor" data-testid="course-stop-editor">
                    {editing.stops.map((stop, i) => {
                      const leg = draftPreview.legs[i]
                      return (
                        <li key={stop.place_id} className="course-stop-edit-item" data-testid={`course-stop-item-${i}`}>
                          <div className="course-stop-edit-row">
                            <span className="course-stop-num" aria-hidden="true">
                              {i + 1}
                            </span>
                            <div className="course-stop-edit-main">
                              <div className="course-stop-edit-titlerow">
                                <span className="course-stop-edit-title">{draftPreview.stops[i]?.title ?? stop.title}</span>
                                <WeatherBadge
                                  lat={stop.lat}
                                  lng={stop.lng}
                                  date={editing.date || null}
                                  compact
                                  className="course-edit-weather"
                                  testId={`course-edit-stop-weather-${i}`}
                                />
                              </div>
                              <input
                                type="text"
                                className="course-stop-memo-input"
                                value={stop.memo ?? ''}
                                onChange={(e) => setStopMemo(i, e.target.value)}
                                placeholder="간단 메모·시간 (예: 오전 10시 · 커피) (선택)"
                                aria-label={`${i + 1}번째 장소 메모`}
                                data-testid={`course-stop-memo-${i}`}
                                maxLength={80}
                              />
                            </div>
                            <div className="course-stop-edit-actions">
                              <button
                                type="button"
                                className="course-order-btn"
                                onClick={() => moveStop(i, -1)}
                                disabled={i === 0}
                                aria-label={`${i + 1}번째 장소 위로`}
                                data-testid={`course-stop-up-${i}`}
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                className="course-order-btn"
                                onClick={() => moveStop(i, 1)}
                                disabled={i === editing.stops.length - 1}
                                aria-label={`${i + 1}번째 장소 아래로`}
                                data-testid={`course-stop-down-${i}`}
                              >
                                ↓
                              </button>
                              <button
                                type="button"
                                className="course-order-btn course-order-btn--remove"
                                onClick={() => removeStop(i)}
                                aria-label={`${i + 1}번째 장소 빼기`}
                                data-testid={`course-stop-remove-${i}`}
                              >
                                <CloseIcon size={11} strokeWidth={2.4} />
                              </button>
                            </div>
                          </div>
                          {leg && (
                            <div className="course-leg course-leg--edit">
                              <span className="course-leg-arrow" aria-hidden="true">
                                ↓
                              </span>
                              <span className="course-leg-line" aria-hidden="true" />
                              <span className="course-leg-text">
                                {leg.meters !== null ? formatDistance(leg.meters) : '거리 미상'}
                              </span>
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ol>
                )}
              </section>

              {error && (
                <p className="course-error" role="alert" data-testid="course-error">
                  {error}
                </p>
              )}

              <div className="course-form-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setEditing(null)
                    setError('')
                  }}
                  data-testid="course-cancel-btn"
                >
                  취소
                </button>
                <button
                  type="button"
                  className="btn btn-key"
                  onClick={() => void handleSave()}
                  disabled={saving}
                  data-testid="course-save-btn"
                >
                  {saving ? '저장 중…' : editing.id ? '코스 수정 저장' : '코스 저장'}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="courses-top-row">
                <p className="courses-intro">
                  {activeRoom
                    ? `${activeRoom.emoji ? `${activeRoom.emoji} ` : ''}${activeRoom.name} 장소를 1 → 2 → 3 순서로 묶어 나들이 코스를 만들어 보세요.`
                    : '저장한 장소를 1 → 2 → 3 순서로 묶어 나들이 코스를 만들어 보세요.'}
                </p>
                <button type="button" className="btn btn-key btn-sm course-new-btn" onClick={startNew} data-testid="course-new-btn">
                  <PlusIcon size={14} strokeWidth={2.2} /> 새 코스
                </button>
              </div>

              {courses.length === 0 ? (
                <div className="courses-empty" data-testid="courses-empty">
                  <span className="courses-empty-icon" aria-hidden="true">
                    <CourseIcon size={30} />
                  </span>
                  <p className="courses-empty-title">아직 만든 나들이 코스가 없어요</p>
                  <p className="courses-empty-desc">
                    `새 코스`를 누르고 가고 싶은 곳을 순서대로 골라 보세요. 구간 거리와 지도 링크, 포토맵 동선까지 한 번에
                    볼 수 있어요.
                  </p>
                </div>
              ) : (
                <div className="courses-list" data-testid="courses-list">
                  {courses.map((course) => {
                    const stops = resolveCourseStops(course, places)
                    const legs = courseLegs(stops)
                    const total = courseTotalMeters(stops)
                    const dateLabel = formatCourseDate(course.course_date)
                    const confirming = confirmDeleteId === course.id
                    return (
                      <article
                        key={course.id}
                        ref={(el) => {
                          if (el) cardRefs.current.set(course.id, el)
                          else cardRefs.current.delete(course.id)
                        }}
                        className={`course-card${focusCourseId === course.id ? ' is-focused' : ''}`}
                        data-testid="course-card"
                        data-course-id={course.id}
                        data-focused={focusCourseId === course.id ? 'true' : 'false'}
                      >
                        <div className="course-card-head">
                          <div className="course-card-heading">
                            <h3 className="course-card-title">{course.title}</h3>
                            <div className="course-card-meta">
                              <span className={`course-scope-badge${course.room_id ? ' is-room' : ''}`} data-testid="course-scope-badge">
                                {scopeLabel(course, rooms)}
                              </span>
                              {dateLabel && (
                                <span className="course-date" data-testid="course-date">
                                  <CalendarIcon size={12} /> {dateLabel}
                                </span>
                              )}
                              {(() => {
                                const weatherStop = stops.find((s) => stopHasCoords(s))
                                return weatherStop ? (
                                  <WeatherBadge
                                    lat={weatherStop.lat}
                                    lng={weatherStop.lng}
                                    date={course.course_date}
                                    compact
                                    className="course-card-weather"
                                    testId="course-weather"
                                  />
                                ) : null
                              })()}
                            </div>
                          </div>
                          <div className="course-card-tools">
                            {stops.length >= 2 && stops.filter((s) => stopHasCoords(s)).length >= 2 && (
                              <button
                                type="button"
                                className="course-tool-btn"
                                onClick={() => {
                                  startEdit(course)
                                  setSortPanelOpen(true)
                                  setSortResult(null)
                                }}
                                aria-label={`${course.title} 최단 동선 정렬`}
                                data-testid="course-sort-open-btn"
                              >
                                <NaviIcon size={13} /> 최단 동선
                              </button>
                            )}
                            <button
                              type="button"
                              className="course-tool-btn"
                              onClick={() => startEdit(course)}
                              aria-label={`${course.title} 편집`}
                              data-testid="course-edit-btn"
                            >
                              <PencilIcon size={13} /> 편집
                            </button>
                            <button
                              type="button"
                              className="course-tool-btn course-tool-btn--danger"
                              onClick={() => setConfirmDeleteId((prev) => (prev === course.id ? null : course.id))}
                              aria-label={`${course.title} 삭제`}
                              aria-expanded={confirming}
                              data-testid="course-delete-btn"
                            >
                              <TrashIcon size={13} />
                            </button>
                          </div>
                        </div>

                        {confirming && (
                          <div className="course-delete-confirm" role="alertdialog" aria-label={`${course.title} 삭제 확인`} data-testid="course-delete-confirm">
                            <span>이 코스를 삭제할까요?</span>
                            <div className="course-delete-actions">
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                onClick={() => setConfirmDeleteId(null)}
                                data-testid="course-delete-cancel"
                              >
                                취소
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger btn-xs"
                                onClick={() => void handleDelete(course)}
                                disabled={deleting}
                                data-testid="course-delete-confirm-btn"
                              >
                                삭제
                              </button>
                            </div>
                          </div>
                        )}

                        {stops.length === 0 ? (
                          <p className="course-empty-hint">아직 담긴 장소가 없어요. 편집에서 장소를 골라 보세요.</p>
                        ) : (
                          <ol className="course-steps" data-testid="course-steps">
                            {stops.map((s, i) => {
                              const leg = legs[i]
                              return (
                                <li key={`${s.placeId}-${i}`} className="course-step" data-testid={`course-step-${i}`}>
                                  <div className="course-step-row">
                                    <span className="course-stop-num" aria-hidden="true">
                                      {i + 1}
                                    </span>
                                    <div className="course-step-main">
                                      <span className="course-step-title">{s.title}</span>
                                      {s.memo && <span className="course-step-memo">{s.memo}</span>}
                                      <WeatherBadge
                                        lat={s.lat}
                                        lng={s.lng}
                                        date={course.course_date}
                                        compact
                                        className="course-step-weather"
                                        testId={`course-stop-weather-${i}`}
                                      />
                                    </div>
                                    <div className="course-step-links">
                                      <button
                                        type="button"
                                        className="course-navibtn"
                                        data-testid={`course-stop-navi-${i}`}
                                        aria-label={`${s.title} 길찾기`}
                                        onClick={() =>
                                          setNaviTarget({
                                            title: s.title,
                                            region: s.region,
                                            map_url: s.stop.map_url,
                                            lat: s.lat,
                                            lng: s.lng,
                                          })
                                        }
                                      >
                                        <NaviIcon size={12} /> 길찾기
                                      </button>
                                      <a
                                        className="course-maplink"
                                        href={s.mapHref}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        data-testid="course-stop-maplink"
                                        aria-label={`${s.title} 지도 열기`}
                                      >
                                        <PinIcon size={12} /> 지도 열기 ↗
                                      </a>
                                    </div>
                                  </div>
                                  {leg && (
                                    <div className="course-leg" data-testid={`course-leg-${i}`}>
                                      <span className="course-leg-arrow" aria-hidden="true">
                                        ↓
                                      </span>
                                      <span className="course-leg-line" aria-hidden="true" />
                                      <span className="course-leg-text">
                                        {leg.meters !== null ? formatDistance(leg.meters) : '거리 미상'}
                                      </span>
                                    </div>
                                  )}
                                </li>
                              )
                            })}
                          </ol>
                        )}

                        <div className="course-card-summary" data-testid="course-summary-line">
                          <span>{stops.length}곳</span>
                          {total !== null && (
                            <>
                              <span className="course-summary-dot" aria-hidden="true">
                                ·
                              </span>
                              <span>구간 직선거리 약 {formatDistance(total)}</span>
                            </>
                          )}
                        </div>

                        <div className="course-card-actions">
                          <button
                            type="button"
                            className="btn btn-key btn-sm course-map-btn"
                            onClick={() => onViewOnMap(course)}
                            data-testid="course-map-btn"
                          >
                            <PinIcon size={13} /> 포토맵에서 동선 보기
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => void handleCopy(course)}
                            data-testid="course-copy-btn"
                          >
                            <ClipboardIcon size={13} /> 요약 복사
                          </button>
                          {canShare && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => void handleShare(course)}
                              data-testid="course-share-btn"
                            >
                              <ShareIcon size={13} /> 공유
                            </button>
                          )}
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </div>
        {naviTarget && <NaviPicker target={naviTarget} onClose={() => setNaviTarget(null)} />}
      </div>
    </div>
  )
}
