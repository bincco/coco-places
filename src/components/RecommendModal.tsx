import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Place } from '../types'
import {
  describeGeolocationError,
  formatDistance,
  getCurrentPosition,
  hasCoords,
  haversineMeters,
} from '../lib/geo'
import type { LatLng } from '../lib/geo'
import { inferRegionFromAddress } from '../lib/kakao'
import type { MapTarget } from '../lib/mapLinks'
import { normalizeTags, orderTags } from '../lib/tags'
import { visitBadgeLabel } from '../lib/visits'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import { CoverFallback } from './CoverFallback'
import { NaviPicker } from './MapPicker'
import { CheckIcon, CloseIcon, DiceIcon, NaviIcon, PinIcon, RepeatIcon, TagIcon } from './Icons'

/** 방문 여부 조건 — 전체 / 미방문만(가볼 곳) / 재방문 희망(`또 갈래`) */
type RouletteStatus = 'all' | 'wish' | 'revisit'

const STATUS_OPTIONS: [RouletteStatus, string][] = [
  ['all', '전체'],
  ['wish', '미방문만'],
  ['revisit', '재방문 희망'],
]

/** 거리 조건 — 전체 / 10km 이내 / 30km 이내 (현재 위치 기준) */
type DistCond = 'all' | '10' | '30'

const DIST_OPTIONS: [DistCond, string][] = [
  ['all', '전체'],
  ['10', '10km 이내'],
  ['30', '30km 이내'],
]

const DIST_RADIUS_M: Record<DistCond, number | null> = {
  all: null,
  '10': 10000,
  '30': 30000,
}

/** 룰렛 릴 카드 한 장의 크기(px)·간격·슬롯 폭 */
const REEL_CARD_W = 124
const REEL_GAP = 10
const REEL_SLOT = REEL_CARD_W + REEL_GAP
/** 룰렛이 도는 시간(ms) */
const SPIN_MS = 2300

interface SpinState {
  items: Place[]
  winnerId: string
  winnerIndex: number
  /** 릴 왼쪽 기준 시작·도착 translateX(px). left:50% 기준이라 창 너비와 무관하게 가운데 카드가 맞춰진다 */
  startX: number
  endX: number
}

interface RecommendModalProps {
  open: boolean
  /** 모아보기에 보이는 내 장소 전체 (공유방이면 그 방 장소) */
  places: Place[]
  onClose: () => void
  onOpenDetail: (place: Place) => void
  onNotify?: (message: string) => void
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/** 룰렛 릴 위 작은 폴라로이드 카드 한 장 */
function ReelCard({ place }: { place: Place }) {
  const [imgError, setImgError] = useState(false)
  const src = place.image_url.trim()
  useEffect(() => {
    setImgError(false)
  }, [src])
  return (
    <div className="roulette-card" aria-hidden="true">
      <div className="roulette-card-photo">
        {src && !imgError ? (
          <img
            src={src}
            alt=""
            draggable={false}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setImgError(true)}
          />
        ) : (
          <CoverFallback category={place.category} title={place.title} className="roulette-card-fallback" />
        )}
      </div>
      <span className="roulette-card-title">{place.title.trim() || '이름 없는 장소'}</span>
    </div>
  )
}

/**
 * 🎲 조건 맞춤 `오늘 어디 갈까?` 룰렛 모달 — AI 키 없이 바로 동작한다.
 * 거리(전체 / 10km / 30km) · 방문 여부(전체 / 미방문만 / 재방문 희망) · 실용 태그를 고르면
 * 조건에 맞는 후보 수가 실시간으로 바뀌고, `룰렛 돌리기`를 누르면 폴라로이드 카드가 슬롯처럼
 * 넘어가는 애니메이션 끝에 한 곳이 당첨된다. 결과에서 `상세 보기` · `길찾기` · `다시 돌리기`.
 */
export function RecommendModal({ open, places, onClose, onOpenDetail, onNotify }: RecommendModalProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null)
  const spinTimerRef = useRef<number | null>(null)
  const spinRef = useRef<SpinState | null>(null)

  const [statusCond, setStatusCond] = useState<RouletteStatus>('all')
  const [distCond, setDistCond] = useState<DistCond>('all')
  const [tagConds, setTagConds] = useState<string[]>([])
  const [pos, setPos] = useState<LatLng | null>(null)
  const [posBusy, setPosBusy] = useState(false)

  const [phase, setPhase] = useState<'idle' | 'spinning' | 'result'>('idle')
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [spin, setSpin] = useState<SpinState | null>(null)
  const [spinGo, setSpinGo] = useState(false)
  const [spinTick, setSpinTick] = useState(0)
  const [imgError, setImgError] = useState(false)
  const [naviTarget, setNaviTarget] = useState<MapTarget | null>(null)

  const clearSpinTimer = useCallback(() => {
    if (spinTimerRef.current !== null) {
      window.clearTimeout(spinTimerRef.current)
      spinTimerRef.current = null
    }
  }, [])

  const resetStage = useCallback(() => {
    clearSpinTimer()
    spinRef.current = null
    setPhase('idle')
    setPickedId(null)
    setSpin(null)
    setSpinGo(false)
    setImgError(false)
  }, [clearSpinTimer])

  // 모달을 열 때마다 조건·결과를 새로 시작한다
  useEffect(() => {
    if (!open) {
      resetStage()
      return
    }
    setStatusCond('all')
    setDistCond('all')
    setTagConds([])
    setPos(null)
    setPosBusy(false)
    setNaviTarget(null)
  }, [open, resetStage])

  // 조건이나 장소 목록이 바뀌면 돌리던 룰렛·결과를 지우고 후보 수만 다시 보여 준다
  useEffect(() => {
    resetStage()
  }, [statusCond, distCond, tagConds, pos, places.length, resetStage])

  // 언마운트 시 타이머 정리
  useEffect(() => () => clearSpinTimer(), [clearSpinTimer])

  useBodyScrollLock(open)
  useSwipeToDismiss(sheetRef, open, onClose)
  useVisualViewportFit(open, sheetRef)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (document.querySelector('.map-picker')) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // 지금 장소들에 붙어 있는 실용 태그 (프리셋 순서 → 가나다순)
  const availableTags = useMemo(() => {
    const set = new Set<string>()
    places.forEach((p) => normalizeTags(p.tags).forEach((t) => set.add(t)))
    return orderTags(Array.from(set).sort((a, b) => a.localeCompare(b, 'ko')))
  }, [places])

  const noCoordCount = useMemo(() => places.filter((p) => !hasCoords(p)).length, [places])

  const candidates = useMemo(() => {
    const radius = DIST_RADIUS_M[distCond]
    return places.filter((p) => {
      if (statusCond === 'wish' && p.status !== 'wish') return false
      if (statusCond === 'revisit' && p.revisit !== true) return false
      if (tagConds.length > 0) {
        const tags = normalizeTags(p.tags)
        if (!tagConds.every((tag) => tags.includes(tag))) return false
      }
      if (radius !== null) {
        if (!pos || !hasCoords(p)) return false
        if (haversineMeters(pos, { lat: p.lat as number, lng: p.lng as number }) > radius) return false
      }
      return true
    })
  }, [places, statusCond, distCond, tagConds, pos])

  const picked = pickedId ? candidates.find((p) => p.id === pickedId) ?? null : null

  const finishSpin = useCallback(() => {
    const current = spinRef.current
    if (!current) return
    clearSpinTimer()
    spinRef.current = null
    setSpinGo(false)
    setPickedId(current.winnerId)
    setPhase('result')
    setSpinTick((t) => t + 1)
  }, [clearSpinTimer])

  const startSpin = useCallback(
    (excludeId?: string | null) => {
      if (candidates.length === 0 || phase === 'spinning') return
      const pool = excludeId && candidates.length > 1 ? candidates.filter((p) => p.id !== excludeId) : candidates
      const winner = pool[Math.floor(Math.random() * pool.length)]
      setImgError(false)
      setSpinTick((t) => t + 1)

      // 모션 줄이기 설정이면 애니메이션 없이 바로 결과를 보여 준다
      if (prefersReducedMotion()) {
        clearSpinTimer()
        spinRef.current = null
        setSpin(null)
        setSpinGo(false)
        setPickedId(winner.id)
        setPhase('result')
        return
      }

      const winnerIndex = 16 + Math.floor(Math.random() * 3)
      const total = winnerIndex + 4
      const items: Place[] = []
      for (let i = 0; i < total; i += 1) {
        items.push(
          i === winnerIndex ? winner : candidates[Math.floor(Math.random() * candidates.length)],
        )
      }
      const next: SpinState = {
        items,
        winnerId: winner.id,
        winnerIndex,
        startX: -(REEL_CARD_W / 2),
        endX: -(winnerIndex * REEL_SLOT + REEL_CARD_W / 2),
      }
      spinRef.current = next
      setSpin(next)
      setSpinGo(false)
      setPhase('spinning')
      clearSpinTimer()
      // 한 프레임 그린 뒤 transition 을 켜고 도착 위치로 보낸다 (transitionend 가 안 와도 타이머로 마무리)
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setSpinGo(true))
      })
      spinTimerRef.current = window.setTimeout(finishSpin, SPIN_MS + 400)
    },
    [candidates, phase, clearSpinTimer, finishSpin],
  )

  const handleDistSelect = (next: DistCond) => {
    if (posBusy || next === distCond) return
    if (next === 'all') {
      setDistCond('all')
      return
    }
    if (pos) {
      setDistCond(next)
      return
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      onNotify?.('이 기기에서는 위치 기능을 쓸 수 없어요 — 거리 조건을 쓸 수 없어요')
      return
    }
    setPosBusy(true)
    getCurrentPosition()
      .then((nextPos) => {
        setPos(nextPos)
        setDistCond(next)
      })
      .catch((err) => {
        onNotify?.(describeGeolocationError(err))
        setDistCond('all')
      })
      .finally(() => setPosBusy(false))
  }

  if (!open) return null

  const distRadius = DIST_RADIUS_M[distCond]
  const pickedDistance =
    picked && pos && hasCoords(picked) ? haversineMeters(pos, { lat: picked.lat as number, lng: picked.lng as number }) : null
  const pickedTags = picked ? normalizeTags(picked.tags) : []
  const pickedRegion = picked?.region ? (inferRegionFromAddress(picked.region) || picked.region).trim() : ''
  const pickedBadge = picked && picked.status === 'visited' ? visitBadgeLabel(picked) : ''
  const pickedImage = picked?.image_url.trim() ?? ''

  return (
    <div
      className="modal-backdrop open"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="modal-sheet recommend-sheet roulette-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="recommend-title"
        data-testid="recommend-modal"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title modal-title--icon" id="recommend-title">
            <DiceIcon size={18} /> 오늘 어디 갈까? <span className="roulette-title-pill">룰렛</span>
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="룰렛 닫기" data-testid="recommend-close">
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="modal-body recommend-body roulette-body">
          {places.length === 0 ? (
            <div className="recommend-placeholder" data-testid="recommend-placeholder">
              <DiceIcon size={28} />
              <p>담아 둔 장소가 아직 없어요. 먼저 장소를 담아 주세요.</p>
            </div>
          ) : (
            <>
              <div className="recommend-section">
                <span className="recommend-label">방문 여부</span>
                <div className="recommend-chips" role="group" aria-label="방문 여부 조건">
                  {STATUS_OPTIONS.map(([value, label]) => {
                    const active = statusCond === value
                    return (
                      <button
                        key={value}
                        type="button"
                        className={`recommend-chip${active ? ' active' : ''}`}
                        aria-pressed={active}
                        data-testid={`recommend-status-${value}`}
                        onClick={() => setStatusCond(value)}
                      >
                        {value === 'revisit' ? <RepeatIcon size={12} /> : null}
                        {label}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="recommend-section">
                <span className="recommend-label">
                  <PinIcon size={12} /> 거리
                </span>
                <div className="recommend-chips" role="group" aria-label="거리 조건">
                  {DIST_OPTIONS.map(([value, label]) => {
                    const active = distCond === value
                    const busyHere = posBusy && value !== 'all'
                    return (
                      <button
                        key={value}
                        type="button"
                        className={`recommend-chip${active ? ' active' : ''}`}
                        aria-pressed={active}
                        data-testid={`recommend-dist-${value}`}
                        onClick={() => handleDistSelect(value)}
                        disabled={posBusy}
                      >
                        {busyHere ? '위치 찾는 중…' : label}
                      </button>
                    )
                  })}
                </div>
                {distRadius !== null && pos && (
                  <span className="roulette-pos-note" data-testid="roulette-pos-note">
                    <PinIcon size={11} /> 현재 위치 기준 {distRadius === 10000 ? '10km' : '30km'} 이내
                    {noCoordCount > 0 ? ` · 좌표 없는 ${noCoordCount}곳은 빠져요` : ''}
                  </span>
                )}
              </div>

              {availableTags.length > 0 && (
                <div className="recommend-section">
                  <span className="recommend-label">
                    <TagIcon size={12} /> 태그
                  </span>
                  <div className="recommend-chips" role="group" aria-label="태그 조건">
                    {availableTags.map((tag) => {
                      const active = tagConds.includes(tag)
                      return (
                        <button
                          key={tag}
                          type="button"
                          className={`recommend-chip${active ? ' active' : ''}`}
                          aria-pressed={active}
                          data-testid={`recommend-tag-${tag}`}
                          onClick={() =>
                            setTagConds((prev) => (active ? prev.filter((t) => t !== tag) : [...prev, tag]))
                          }
                        >
                          {active && <CheckIcon size={11} strokeWidth={2.6} />}
                          {tag}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {phase === 'result' && picked ? (
                <div
                  className="recommend-result"
                  key={`${picked.id}-${spinTick}`}
                  data-testid="recommend-result"
                  data-place-id={picked.id}
                >
                  <div className="recommend-photo">
                    {pickedImage && !imgError ? (
                      <img
                        className="recommend-photo-img"
                        src={pickedImage}
                        alt={picked.title}
                        draggable={false}
                        referrerPolicy="no-referrer"
                        onError={() => setImgError(true)}
                      />
                    ) : (
                      <CoverFallback
                        category={picked.category}
                        title={picked.title}
                        className="recommend-photo-img cover-fallback"
                      />
                    )}
                    {picked.status === 'visited' && (
                      <span className="recommend-badge recommend-badge--visited">{pickedBadge || '방문함'}</span>
                    )}
                    {picked.revisit === true && (
                      <span className="recommend-badge recommend-badge--revisit">
                        <RepeatIcon size={10} strokeWidth={2.2} /> 또 갈래
                      </span>
                    )}
                    {pickedDistance !== null && (
                      <span className="recommend-badge recommend-badge--distance">
                        <PinIcon size={10} /> {formatDistance(pickedDistance)}
                      </span>
                    )}
                  </div>
                  <div className="recommend-info">
                    <div className="tag-row recommend-meta">
                      {pickedRegion && (
                        <span className="tag tag-region">
                          <PinIcon size={11} /> {pickedRegion}
                        </span>
                      )}
                      {picked.category && <span className="tag tag-category">{picked.category}</span>}
                    </div>
                    <h3 className="recommend-title">{picked.title}</h3>
                    {picked.summary && <p className="recommend-summary">{picked.summary}</p>}
                    {pickedTags.length > 0 && (
                      <div className="tag-row recommend-tags">
                        {pickedTags.map((tag) => (
                          <span key={tag} className="tag tag-practical">
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : phase === 'spinning' && spin ? (
                <div className="roulette-stage" data-testid="roulette-stage">
                  <div className="roulette-window" data-testid="roulette-window">
                    <div
                      className="roulette-reel"
                      style={{
                        transform: `translate3d(${spinGo ? spin.endX : spin.startX}px, 0, 0)`,
                        transition: spinGo ? `transform ${SPIN_MS}ms cubic-bezier(0.12, 0.76, 0.08, 1)` : 'none',
                      }}
                      onTransitionEnd={(e) => {
                        if (e.target === e.currentTarget && e.propertyName === 'transform') finishSpin()
                      }}
                    >
                      {spin.items.map((item, idx) => (
                        <ReelCard key={`${item.id}-${idx}`} place={item} />
                      ))}
                    </div>
                    <span className="roulette-marker" aria-hidden="true" />
                  </div>
                  <p className="roulette-spinning-text" role="status" data-testid="roulette-spinning-text">
                    두구두구… 룰렛이 도는 중이에요
                  </p>
                </div>
              ) : (
                <div className="recommend-placeholder" data-testid="recommend-placeholder">
                  <span className="recommend-placeholder-icon" aria-hidden="true">
                    <DiceIcon size={26} />
                  </span>
                  <p>
                    {candidates.length > 0
                      ? `조건에 맞는 장소 ${candidates.length}곳 중 한 곳을 룰렛으로 뽑아 드려요`
                      : '조건에 맞는 장소가 없어요 — 조건을 바꿔 보세요'}
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        {/* 하단 고정 영역 — 조건을 고르거나 결과가 길어져도 돌리기·다시 돌리기·길찾기·상세 보기가 항상 보인다 */}
        {places.length > 0 && (
          <div className="recommend-footer roulette-footer">
            <p className="recommend-count-line" data-testid="recommend-candidate-count">
              조건에 맞는 장소 <strong>{candidates.length}곳</strong>
            </p>

            <div className="recommend-actions">
              {phase === 'result' && picked ? (
                <>
                  <button
                    type="button"
                    className="btn btn-ghost recommend-again-btn"
                    data-testid="recommend-again"
                    onClick={() => startSpin(picked.id)}
                  >
                    <DiceIcon size={15} /> 다시 돌리기
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost recommend-navi-btn"
                    data-testid="recommend-navi"
                    onClick={() => setNaviTarget(picked)}
                  >
                    <NaviIcon size={15} /> 길찾기
                  </button>
                  <button
                    type="button"
                    className="btn btn-key recommend-detail-btn"
                    data-testid="recommend-detail"
                    onClick={() => onOpenDetail(picked)}
                  >
                    상세 보기
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-key recommend-pick-btn"
                  data-testid="recommend-pick"
                  onClick={() => startSpin(null)}
                  disabled={candidates.length === 0 || phase === 'spinning' || posBusy}
                >
                  <DiceIcon size={15} /> {phase === 'spinning' ? '룰렛 돌리는 중…' : '룰렛 돌리기'}
                </button>
              )}
            </div>
          </div>
        )}

        {naviTarget && <NaviPicker target={naviTarget} onClose={() => setNaviTarget(null)} />}
      </div>
    </div>
  )
}
