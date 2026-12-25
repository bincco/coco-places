import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Place } from '../types'
import { inferRegionFromAddress } from '../lib/kakao'
import { buildMapChoices, buildNaviChoices, hasMapData } from '../lib/mapLinks'
import type { MapTarget } from '../lib/mapLinks'
import { ArrowUpRightIcon, CloseIcon, PinIcon } from './Icons'

interface MapPickerProps {
  /** 지도/길찾기 대상 — 장소(Place) 또는 코스 스탑·룰렛 결과처럼 이름·좌표만 있는 대상 */
  target: MapTarget
  /** 'map'(기본): 지도에서 열기 · 'navi': 길찾기(도착지 지정) */
  mode?: 'map' | 'navi'
  onClose: () => void
}

/**
 * 지도 앱 4종(카카오맵·네이버지도·티맵·구글지도) 선택 팝업/시트. body 로 포털 렌더해 카드 overflow 에 잘리지 않게 함.
 * mode='navi' 이면 같은 4종의 길찾기(도착지 지정) 링크를 보여 준다.
 */
export function MapPicker({ target, mode = 'map', onClose }: MapPickerProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const isNavi = mode === 'navi'
  const choices = isNavi ? buildNaviChoices(target) : buildMapChoices(target)
  const ready = hasMapData(target)
  const title = target.title.trim() || '장소'
  const regionRaw = (target.region ?? '').trim()
  const region = (inferRegionFromAddress(regionRaw) || regionRaw).trim()
  const hasAnyCoords =
    typeof target.lat === 'number' && typeof target.lng === 'number' && Number.isFinite(target.lat) && Number.isFinite(target.lng)

  return createPortal(
    <div
      className="map-picker-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className={`map-picker${isNavi ? ' map-picker--navi' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={`${title} ${isNavi ? '길찾기' : '지도에서 열기'}`}
        data-testid={isNavi ? 'navi-picker' : 'map-picker'}
      >
        <div className="map-picker-head">
          <div className="map-picker-heading">
            <span className="map-picker-badge" aria-hidden="true">
              <PinIcon size={20} />
            </span>
            <div className="map-picker-heading-text">
              <h3 className="map-picker-title">{title}</h3>
              <p className="map-picker-sub">
                {region ? `${region} · ` : ''}
                {isNavi ? '길찾기 앱으로 보내기' : '지도에서 열기'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn map-picker-close"
            onClick={onClose}
            aria-label={isNavi ? '길찾기 선택 닫기' : '지도 선택 닫기'}
          >
            <CloseIcon size={15} />
          </button>
        </div>

        {!ready && !isNavi && (
          <p className="map-picker-notice" role="status">
            아직 지도 링크·좌표가 없어요. 장소명으로 검색해 열거나, 수정 → 검색으로 지도를 연결해 주세요.
          </p>
        )}
        {isNavi && !hasAnyCoords && ready && (
          <p className="map-picker-notice" role="status">
            좌표가 없어 장소명{region ? `·지역` : ''}으로 길찾기를 검색해 열어요.
          </p>
        )}

        <div className="map-picker-grid">
          {choices.map((choice) => (
            <a
              key={choice.id}
              className={`map-picker-item map-picker-${choice.id}`}
              href={choice.href}
              data-testid={isNavi ? `navi-${choice.id}` : `map-${choice.id}`}
              {...(choice.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              onClick={onClose}
              aria-label={choice.note ? `${choice.label} — ${choice.note}` : `${choice.label}에서 ${isNavi ? '길찾기 열기' : '열기'}`}
            >
              <span className="map-picker-label">{choice.label}</span>
              {choice.note && <span className="map-picker-note">{choice.note}</span>}
            </a>
          ))}
        </div>

        <p className="map-picker-hint">
          {isNavi
            ? hasAnyCoords
              ? '장소명과 좌표를 도착지로 넘겨 바로 길찾기를 열어요. 출발지는 현재 위치예요.'
              : '좌표 없이 장소명으로 길찾기를 검색해 열어요.'
            : ready
              ? '카카오맵은 저장된 지도 링크를 먼저 쓰고, 없으면 좌표·장소명으로 찾아요.'
              : '지도 4종 모두 장소명으로 검색해 열어요.'}
        </p>
      </div>
    </div>,
    document.body,
  )
}

/** 🧭 원터치 길찾기 시트 — 카카오맵·네이버지도·티맵·구글지도로 도착지(이름·좌표)를 넘긴다 */
export function NaviPicker({ target, onClose }: { target: MapTarget; onClose: () => void }) {
  return <MapPicker target={target} mode="navi" onClose={onClose} />
}

interface RegionMapButtonProps {
  place: Place
  className?: string
  /** 'tag'(기본): 카드용 알약 태그 · 'list': 리스트 보기 왼쪽 열(상태별 핀 점 + 지역명) */
  variant?: 'tag' | 'list'
}

/** 지역 태그 버튼 — 누르면 지도 선택 팝업(4종)이 열립니다. */
export function RegionMapButton({ place, className, variant = 'tag' }: RegionMapButtonProps) {
  const [open, setOpen] = useState(false)
  const ready = hasMapData(place)
  const isList = variant === 'list'
  const isVisited = place.status === 'visited'
  // 저장된 region 이 상세 주소여도 배지에는 짧은 지역명만 표시한다(예: '경북 성주군 월항면 …' → '성주').
  const regionLabel = (inferRegionFromAddress(place.region) || place.region).trim()
  const baseClass = isList
    ? `list-region-btn region-map-btn${ready ? '' : ' is-empty'} ${isVisited ? 'is-visited' : 'is-wish'}`
    : `${className ?? 'tag tag-region'} region-map-btn${ready ? '' : ' is-empty'}`

  return (
    <>
      <button
        type="button"
        className={baseClass}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={
          isList
            ? `${regionLabel || '지역 없음'} — 지도에서 열기 (${isVisited ? '다녀온 곳' : '가볼 곳'})`
            : `${regionLabel || '지역'} — 지도에서 열기`
        }
        title={ready ? '지도 앱으로 열기' : '지도 링크·좌표 없음 — 장소명으로 검색'}
        onClick={(e) => {
          e.stopPropagation()
          setOpen(true)
        }}
      >
        {isList ? (
          <>
            <span className="list-pin" aria-hidden="true" />
            <span className="list-region-text">{regionLabel || '지역'}</span>
            <span className="list-region-caret" aria-hidden="true">
              <ArrowUpRightIcon size={10} strokeWidth={2.2} />
            </span>
          </>
        ) : (
          <>
            <PinIcon size={12} strokeWidth={1.9} />
            {regionLabel || '지역'}
            <span className="region-map-caret" aria-hidden="true">
              <ArrowUpRightIcon size={10} strokeWidth={2.2} />
            </span>
          </>
        )}
      </button>
      {open && <MapPicker target={place} onClose={() => setOpen(false)} />}
    </>
  )
}
