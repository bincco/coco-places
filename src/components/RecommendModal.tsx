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
import { PRESET_TAGS, normalizeTags } from '../lib/tags'
import { visitBadgeLabel } from '../lib/visits'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import { CoverFallback } from './CoverFallback'
import { CheckIcon, CloseIcon, DiceIcon, PinIcon, RepeatIcon, TagIcon } from './Icons'

type RecommendStatus = 'wish' | 'revisit' | 'all'

const STATUS_OPTIONS: [RecommendStatus, string][] = [
  ['wish', '가볼 곳만'],
  ['revisit', '또 갈래만'],
  ['all', '전체'],
]

/** `내 주변 가까운 곳` — 이 반경(m) 안이 있으면 그중 가까운 곳들에서 뽑는다 */
const NEARBY_RADIUS_M = 15000
/** 내 주변 — 뽑기 풀에 넣는 최대 곳 수 */
const NEARBY_POOL_SIZE = 8
/** 내 주변에 반경 안 장소가 없을 때 가장 가까운 곳 몇 곳에서 뽑을지 */
const NEARBY_FALLBACK_SIZE = 5

interface RecommendModalProps {
  open: boolean
  /** 모아보기에 보이는 내 장소 전체 (공유방이면 그 방 장소) */
  places: Place[]
  onClose: () => void
  onOpenDetail: (place: Place) => void
  onNotify?: (message: string) => void
}

/**
 * 🎲 `오늘 어디 갈까?` 추천 뽑기 모달 — AI 키 없이 바로 동작한다.
 * 상태(가볼 곳만 / 또 갈래만 / 전체) · 실용 태그 · 내 주변 거리 조건을 고르고
 * `오늘 갈 곳 뽑기` → 조건에 맞는 후보 중 한 곳을 추천 카드로 보여 준다. `다시 뽑기` · `자세히 보기` 연결.
 */
export function RecommendModal({ open, places, onClose, onOpenDetail, onNotify }: RecommendModalProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null)
  const [statusCond, setStatusCond] = useState<RecommendStatus>('wish')
  const [tagConds, setTagConds] = useState<string[]>([])
  const [nearbyOn, setNearbyOn] = useState(false)
  const [nearbyPos, setNearbyPos] = useState<LatLng | null>(null)
  const [nearbyBusy, setNearbyBusy] = useState(false)
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [pickTick, setPickTick] = useState(0)
  const [imgError, setImgError] = useState(false)

  // 모달을 열 때마다 조건과 결과를 새로 시작한다
  useEffect(() => {
    if (!open) return
    setStatusCond('wish')
    setTagConds([])
    setNearbyOn(false)
    setNearbyPos(null)
    setNearbyBusy(false)
    setPickedId(null)
    setPickTick(0)
    setImgError(false)
  }, [open])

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

  // 조건이 바뀌면 이전 추천 결과는 지운다
  useEffect(() => {
    setPickedId(null)
  }, [statusCond, tagConds, nearbyOn, places.length])

  const candidates = useMemo(() => {
    let list = places.filter((p) => {
      if (statusCond === 'wish' && p.status !== 'wish') return false
      if (statusCond === 'revisit' && p.revisit !== true) return false
      if (tagConds.length > 0) {
        const tags = normalizeTags(p.tags)
        if (!tagConds.every((tag) => tags.includes(tag))) return false
      }
      return true
    })
    if (!nearbyOn || !nearbyPos) return list

    const withDistance = list.map((p) => ({
      place: p,
      dist: hasCoords(p) ? haversineMeters(nearbyPos, { lat: p.lat as number, lng: p.lng as number }) : Number.POSITIVE_INFINITY,
    }))
    const within = withDistance
      .filter((row) => row.dist <= NEARBY_RADIUS_M)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, NEARBY_POOL_SIZE)
      .map((row) => row.place)
    if (within.length > 0) return within

    // 반경 안에 아무 곳도 없으면 — 좌표가 있는 가장 가까운 곳들에서 뽑는다 (그래도 없으면 전체)
    list = withDistance
      .filter((row) => Number.isFinite(row.dist))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, NEARBY_FALLBACK_SIZE)
      .map((row) => row.place)
    return list
  }, [places, statusCond, tagConds, nearbyOn, nearbyPos])

  const picked = pickedId ? candidates.find((p) => p.id === pickedId) ?? null : null

  const pick = useCallback(
    (excludeId?: string | null) => {
      if (candidates.length === 0) {
        setPickedId(null)
        return
      }
      const pool = excludeId && candidates.length > 1 ? candidates.filter((p) => p.id !== excludeId) : candidates
      const choice = pool[Math.floor(Math.random() * pool.length)]
      setImgError(false)
      setPickedId(choice.id)
      setPickTick((t) => t + 1)
    },
    [candidates],
  )

  const handleNearbyToggle = () => {
    if (nearbyBusy) return
    if (nearbyOn) {
      setNearbyOn(false)
      setNearbyPos(null)
      return
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      onNotify?.('이 기기에서는 위치 기능을 쓸 수 없어요')
      return
    }
    setNearbyBusy(true)
    getCurrentPosition()
      .then((pos) => {
        setNearbyPos(pos)
        setNearbyOn(true)
      })
      .catch((err) => {
        setNearbyOn(false)
        setNearbyPos(null)
        onNotify?.(describeGeolocationError(err))
      })
      .finally(() => setNearbyBusy(false))
  }

  if (!open) return null

  const pickedDistance =
    picked && nearbyOn && nearbyPos && hasCoords(picked)
      ? haversineMeters(nearbyPos, { lat: picked.lat as number, lng: picked.lng as number })
      : null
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
        className="modal-sheet recommend-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="recommend-title"
        data-testid="recommend-modal"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title modal-title--icon" id="recommend-title">
            <DiceIcon size={18} /> 오늘 어디 갈까?
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="추천 닫기" data-testid="recommend-close">
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="modal-body recommend-body">
          {places.length === 0 ? (
            <div className="recommend-placeholder" data-testid="recommend-placeholder">
              <DiceIcon size={28} />
              <p>담아 둔 장소가 아직 없어요. 먼저 장소를 담아 주세요.</p>
            </div>
          ) : (
            <>
              <div className="recommend-section">
                <span className="recommend-label">상태</span>
                <div className="recommend-chips" role="group" aria-label="추천 상태 조건">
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
                  <TagIcon size={12} /> 실용 태그
                </span>
                <div className="recommend-chips" role="group" aria-label="추천 태그 조건">
                  {PRESET_TAGS.map((tag) => {
                    const active = tagConds.includes(tag)
                    return (
                      <button
                        key={tag}
                        type="button"
                        className={`recommend-chip${active ? ' active' : ''}`}
                        aria-pressed={active}
                        data-testid={`recommend-tag-${tag}`}
                        onClick={() => setTagConds((prev) => (active ? prev.filter((t) => t !== tag) : [...prev, tag]))}
                      >
                        {active && <CheckIcon size={11} strokeWidth={2.6} />}
                        {tag}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="recommend-section">
                <span className="recommend-label">
                  <PinIcon size={12} /> 거리
                </span>
                <div className="recommend-chips" role="group" aria-label="추천 거리 조건">
                  <button
                    type="button"
                    className={`recommend-chip${nearbyOn ? ' active' : ''}`}
                    aria-pressed={nearbyOn}
                    data-testid="recommend-nearby"
                    onClick={handleNearbyToggle}
                    disabled={nearbyBusy}
                  >
                    <PinIcon size={12} /> {nearbyBusy ? '위치 찾는 중…' : '내 주변 가까운 곳'}
                  </button>
                </div>
              </div>

              {picked ? (
                <div
                  className="recommend-result"
                  key={`${picked.id}-${pickTick}`}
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
                      <CoverFallback category={picked.category} title={picked.title} className="recommend-photo-img cover-fallback" />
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
              ) : (
                <div className="recommend-placeholder" data-testid="recommend-placeholder">
                  <span className="recommend-placeholder-icon" aria-hidden="true">
                    <DiceIcon size={26} />
                  </span>
                  <p>
                    {candidates.length > 0
                      ? `조건에 맞는 장소 ${candidates.length}곳 중 한 곳을 뽑아 드려요`
                      : '조건에 맞는 장소가 없어요 — 조건을 바꿔 보세요'}
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        {/* 하단 고정 영역 — 조건을 고르거나 결과가 길어져도 뽑기·다시 뽑기·자세히 보기가 항상 보인다 */}
        {places.length > 0 && (
          <div className="recommend-footer">
            <p className="recommend-count-line" data-testid="recommend-candidate-count">
              조건에 맞는 장소 <strong>{candidates.length}곳</strong>
            </p>

            <div className="recommend-actions">
              {picked ? (
                <>
                  <button
                    type="button"
                    className="btn btn-ghost recommend-again-btn"
                    data-testid="recommend-again"
                    onClick={() => pick(picked.id)}
                    disabled={candidates.length === 0}
                  >
                    <DiceIcon size={15} /> 다시 뽑기
                  </button>
                  <button
                    type="button"
                    className="btn btn-key recommend-detail-btn"
                    data-testid="recommend-detail"
                    onClick={() => onOpenDetail(picked)}
                  >
                    자세히 보기
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-key recommend-pick-btn"
                  data-testid="recommend-pick"
                  onClick={() => pick(null)}
                  disabled={candidates.length === 0}
                >
                  <DiceIcon size={15} /> 오늘 갈 곳 뽑기
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
