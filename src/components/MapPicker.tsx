import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Place } from '../types'
import { inferRegionFromAddress } from '../lib/kakao'
import { buildMapChoices, hasMapData } from '../lib/mapLinks'
import { ArrowUpRightIcon, CloseIcon, PinIcon } from './Icons'

interface MapPickerProps {
  place: Place
  onClose: () => void
}

/** 지도 앱 4종(카카오맵·네이버지도·티맵·구글지도) 선택 팝업/시트. body 로 포털 렌더해 카드 overflow 에 잘리지 않게 함. */
export function MapPicker({ place, onClose }: MapPickerProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const choices = buildMapChoices(place)
  const ready = hasMapData(place)
  const region = (inferRegionFromAddress(place.region) || place.region).trim()

  return createPortal(
    <div
      className="map-picker-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="map-picker" role="dialog" aria-modal="true" aria-label={`${place.title} 지도에서 열기`}>
        <div className="map-picker-head">
          <div className="map-picker-heading">
            <span className="map-picker-badge" aria-hidden="true">
              <PinIcon size={20} />
            </span>
            <div className="map-picker-heading-text">
              <h3 className="map-picker-title">{place.title}</h3>
              <p className="map-picker-sub">{region ? `${region} · ` : ''}지도에서 열기</p>
            </div>
          </div>
          <button type="button" className="icon-btn map-picker-close" onClick={onClose} aria-label="지도 선택 닫기">
            <CloseIcon size={15} />
          </button>
        </div>

        {!ready && (
          <p className="map-picker-notice" role="status">
            아직 지도 링크·좌표가 없어요. 장소명으로 검색해 열거나, 수정 → 검색으로 지도를 연결해 주세요.
          </p>
        )}

        <div className="map-picker-grid">
          {choices.map((choice) => (
            <a
              key={choice.id}
              className={`map-picker-item map-picker-${choice.id}`}
              href={choice.href}
              {...(choice.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              onClick={onClose}
              aria-label={choice.note ? `${choice.label} — ${choice.note}` : `${choice.label}에서 열기`}
            >
              <span className="map-picker-label">{choice.label}</span>
              {choice.note && <span className="map-picker-note">{choice.note}</span>}
            </a>
          ))}
        </div>

        <p className="map-picker-hint">
          {ready
            ? '카카오맵은 저장된 지도 링크를 먼저 쓰고, 없으면 좌표·장소명으로 찾아요.'
            : '지도 4종 모두 장소명으로 검색해 열어요.'}
        </p>
      </div>
    </div>,
    document.body,
  )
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
      {open && <MapPicker place={place} onClose={() => setOpen(false)} />}
    </>
  )
}
