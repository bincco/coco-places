import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { Place, PlaceStatus } from '../types'
import {
  describeGeolocationError,
  formatDistance,
  getCurrentPosition,
  hasCoords,
  haversineMeters,
} from '../lib/geo'
import type { LatLng } from '../lib/geo'
import { inferRegionFromAddress } from '../lib/kakao'
import { CoverFallback } from './CoverFallback'
import { DiceIcon, PinIcon, ResetIcon } from './Icons'

interface NearbyPageProps {
  places: Place[]
  onOpenDetail: (place: Place) => void
  /** 좌표 없는 장소의 「위치 찍기」 — 포토맵에서 위치 찍기 모드로 이어 준다 */
  onPickOnMap: (place: Place) => void
  onAdd: () => void
  /** 공유방을 보고 있을 때만 넘어오는 상단 방 전환 바 */
  roomBar?: ReactNode
  roomContext?: { name: string; emoji: string } | null
  /** `🎲 룰렛` — App 의 조건 맞춤 오늘 어디 갈까? 룰렛 모달을 연다 */
  onOpenRoulette?: () => void
}

type NearbyFilter = 'wish' | 'visited' | 'all'

const FILTER_OPTIONS: [NearbyFilter, string][] = [
  ['wish', '가볼 곳'],
  ['visited', '다녀온 곳'],
  ['all', '전체'],
]

const FILTER_TITLE: Record<NearbyFilter, string> = {
  wish: '내 주변 가볼 곳',
  visited: '내 주변 다녀온 곳',
  all: '내 주변 모든 곳',
}

function shortRegion(region: string): string {
  return (inferRegionFromAddress(region) || region).trim()
}

function formatVisitedDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}. 방문`
}

type LocateState = 'locating' | 'ready' | 'error'

function NearbyThumb({ place }: { place: Place }) {
  const [err, setErr] = useState(false)
  const src = place.image_url.trim()
  useEffect(() => {
    setErr(false)
  }, [src])
  return (
    <div className="nearby-thumb">
      {src && !err ? (
        <img
          className="nearby-thumb-img"
          src={src}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setErr(true)}
        />
      ) : (
        <CoverFallback category={place.category} title={place.title} className="nearby-thumb-img" />
      )}
    </div>
  )
}

/**
 * 내 주변 — 현재 위치에서 가까운 순으로 장소를 보여 준다.
 * 기본은 「가볼 곳」, 칩으로 「다녀온 곳」·「전체」를 오갈 수 있고,
 * 좌표가 없는 장소는 오른쪽 「위치 찍기」로 포토맵 위치 찍기로 연결한다.
 */
export function NearbyPage({
  places,
  onOpenDetail,
  onPickOnMap,
  onAdd,
  roomBar,
  roomContext = null,
  onOpenRoulette,
}: NearbyPageProps) {
  const [filter, setFilter] = useState<NearbyFilter>('wish')
  const [pos, setPos] = useState<LatLng | null>(null)
  const [locateState, setLocateState] = useState<LocateState>('locating')
  const [locateError, setLocateError] = useState('')

  const locate = useCallback(() => {
    setLocateState('locating')
    setLocateError('')
    getCurrentPosition()
      .then((next) => {
        setPos(next)
        setLocateState('ready')
      })
      .catch((err) => {
        setPos(null)
        setLocateState('error')
        setLocateError(describeGeolocationError(err))
      })
  }, [])

  useEffect(() => {
    locate()
  }, [locate])

  const counts = useMemo(
    () => ({
      wish: places.filter((p) => p.status === 'wish').length,
      visited: places.filter((p) => p.status === 'visited').length,
      all: places.length,
    }),
    [places],
  )

  // 필터에 맞는 장소를 거리순으로 정렬 — 좌표 있는 곳(가까운 순) → 좌표 없는 곳(원래 순서)
  const rows = useMemo(() => {
    const filtered = filter === 'all' ? places : places.filter((p) => p.status === (filter as PlaceStatus))
    const withDist = filtered.map((place, index) => ({
      place,
      index,
      dist: pos && hasCoords(place) ? haversineMeters(pos, { lat: place.lat, lng: place.lng }) : null,
    }))
    withDist.sort((a, b) => {
      if (a.dist !== null && b.dist !== null) {
        if (a.dist !== b.dist) return a.dist - b.dist
        return a.index - b.index
      }
      if (a.dist !== null) return -1
      if (b.dist !== null) return 1
      return a.index - b.index
    })
    return withDist
  }, [places, filter, pos])

  const heroSub =
    locateState === 'locating'
      ? '현재 위치를 찾는 중이에요'
      : locateState === 'error'
        ? '현재 위치를 가져오지 못했어요'
        : '현재 위치에서 가까운 순이에요'

  return (
    <section className="nearby-page" aria-label="내 주변" data-testid="nearby-page">
      {roomBar}

      <div className="page-hero nearby-hero">
        <div className="nearby-hero-text">
          <h2 className="page-hero-title" data-testid="nearby-title">
            {FILTER_TITLE[filter]}
          </h2>
          <p className="page-hero-sub" data-testid="nearby-sub">
            {heroSub}
          </p>
        </div>
        {onOpenRoulette && (
          <button
            type="button"
            className="hero-recommend-btn nearby-roulette-btn"
            data-testid="nearby-roulette-open"
            aria-label="오늘 어디 갈까? 룰렛 열기"
            title="조건 맞춤 오늘 어디 갈까? 룰렛"
            onClick={onOpenRoulette}
          >
            <DiceIcon size={15} /> 룰렛
          </button>
        )}
      </div>

      <div className="nearby-filters" role="tablist" aria-label="내 주변 장소 상태">
        {FILTER_OPTIONS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={filter === value}
            className={`nearby-filter-chip${filter === value ? ' active' : ''}`}
            data-testid={`nearby-filter-${value}`}
            onClick={() => setFilter(value)}
          >
            {label}
            <span className="nearby-filter-count">{counts[value]}</span>
          </button>
        ))}
      </div>

      {locateState === 'locating' && (
        <div className="nearby-notice" role="status" data-testid="nearby-locating">
          <PinIcon size={15} />
          <span>현재 위치를 찾고 있어요… 잠시만 기다려 주세요.</span>
        </div>
      )}

      {locateState === 'error' && (
        <div className="nearby-notice nearby-notice--error" role="alert" data-testid="nearby-error">
          <PinIcon size={15} />
          <span className="nearby-notice-text">{locateError}</span>
          <button type="button" className="nearby-retry-btn" onClick={locate} data-testid="nearby-retry">
            <ResetIcon size={12} />
            다시 시도
          </button>
        </div>
      )}

      {rows.length > 0 ? (
        <ul className="nearby-list" aria-label="가까운 순 장소">
          {rows.map(({ place, dist }) => {
            const region = shortRegion(place.region)
            const subParts = [region, place.category].filter(Boolean)
            const hasLocation = hasCoords(place)
            return (
              <li key={place.id} className="nearby-item" data-place-id={place.id}>
                <div
                  className="nearby-card"
                  role="button"
                  tabIndex={0}
                  onClick={() => onOpenDetail(place)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onOpenDetail(place)
                    }
                  }}
                  aria-label={`${place.title} 상세 보기`}
                >
                  <NearbyThumb place={place} />
                  <div className="nearby-main">
                    <h3 className="nearby-name">{place.title}</h3>
                    <p className="nearby-meta">
                      {subParts.length > 0 ? subParts.join(' · ') : '지역 정보 없음'}
                      {place.status === 'visited' && place.visited_at && (
                        <span className="nearby-visited"> · {formatVisitedDate(place.visited_at)}</span>
                      )}
                    </p>
                  </div>
                  {hasLocation ? (
                    dist !== null ? (
                      <span className="nearby-distance" data-testid="nearby-distance">
                        {formatDistance(dist)}
                      </span>
                    ) : null
                  ) : (
                    <button
                      type="button"
                      className="nearby-pick-btn"
                      onClick={(e) => {
                        e.stopPropagation()
                        onPickOnMap(place)
                      }}
                      onKeyDown={(e) => e.stopPropagation()}
                      aria-label={`${place.title} 위치 찍기 — 포토맵에서 위치 지정`}
                      data-testid="nearby-pick-btn"
                    >
                      위치 찍기
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="empty-card">
          <h3 className="empty-title">
            {places.length === 0
              ? roomContext
                ? '공유방에 아직 장소가 없어요'
                : '아직 수집한 장소가 없어요'
              : filter === 'wish'
                ? '가볼 곳으로 담아 둔 장소가 없어요'
                : '조건에 맞는 장소가 없어요'}
          </h3>
          <p className="empty-desc">
            {filter === 'wish' && places.length > 0
              ? '다른 상태를 골라 보거나, + 장소 담기로 새 장소를 모아 보세요.'
              : '캡처 이미지나 링크로 가고 싶은 곳, 다녀온 곳을 모아 보세요.'}
          </p>
          <div className="empty-actions">
            <button type="button" className="btn btn-key" onClick={onAdd}>
              + 장소 담기
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
