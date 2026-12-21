import { useEffect, useRef, useState } from 'react'
import type { Place } from '../types'
import { getLinkButtonInfo, getPlaceLinkUrl } from '../lib/mapLinks'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import { CoverFallback } from './CoverFallback'
import { RegionMapButton } from './MapPicker'
import { CheckIcon, CloseIcon, PencilIcon, PhoneIcon, PinIcon, UserIcon } from './Icons'

interface PlaceDetailModalProps {
  /** 상세 보기로 보여 줄 장소. null 이면 닫힘 */
  place: Place | null
  onClose: () => void
  /** 오른쪽 위 `✏️ 수정` 버튼 — 상세 창을 닫고 PlaceModal(수정 모드)로 전환 */
  onEdit: (place: Place) => void
  /** 사진 오른쪽 위 원형 `✓` 체크 — 가볼 곳 ↔ 다녀온 곳 토글 */
  onToggleVisited: (id: string) => void
}

function formatVisitedDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}. 방문`
}

/**
 * 🔍 장소 상세 보기 모달 — 입력 폼(검색·캡처 바, URL 입력칸, 파일 선택 등)이 전혀 없는 읽기 전용 창.
 * 카드·리스트·앨범 세 보기에서 장소를 누르면 이 창이 열리고, 오른쪽 위 `✏️ 수정`으로 수정 폼으로 넘어갑니다.
 */
export function PlaceDetailModal({ place, onClose, onEdit, onToggleVisited }: PlaceDetailModalProps) {
  const open = place !== null
  const [imgError, setImgError] = useState(false)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const sheetRef = useRef<HTMLDivElement | null>(null)

  const placeId = place?.id ?? null
  const imageSrc = place?.image_url.trim() ?? ''

  useEffect(() => {
    setImgError(false)
  }, [placeId, imageSrc])

  // 장소가 바뀌면 본문 스크롤을 맨 위로
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0
  }, [placeId])

  // iOS Safari 뒷페이지 스크롤 완전 잠금 (참조 카운트 — 모달 전환 시 스크롤 위치 유지)
  useBodyScrollLock(open)
  // 헤더·그랩 핸들(또는 맨 위 본문)에서 아래로 쓸어내리면 닫기
  useSwipeToDismiss(sheetRef, open, onClose)
  // iOS 키보드가 올라와도 모달이 가려지지 않게 보이는 영역에 맞춘다
  useVisualViewportFit(open, sheetRef)

  // Esc 닫기
  // (지도 선택 팝업이 열려 있으면 팝업이 Esc 를 먼저 처리하므로 상세 창은 닫지 않는다)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (document.querySelector('.map-picker')) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  if (!place) return null

  const title = place.title.trim() || '장소 정보'
  const summary = place.summary.trim()
  const memo = place.memo.trim()
  const isVisited = place.status === 'visited'
  const visitedLabel = formatVisitedDate(place.visited_at) || '방문함'
  const linkUrl = getPlaceLinkUrl(place)
  const linkInfo = getLinkButtonInfo(linkUrl)
  const hasLink = Boolean(linkUrl) && !linkInfo.disabled
  const phoneLabel = (place.phone ?? '').trim()
  const phoneHref = `tel:${phoneLabel.replace(/[^\d+]/g, '')}`
  const hasPhone = phoneLabel.length > 0 && phoneHref.length > 4

  return (
    <div
      className="modal-backdrop open"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="modal-sheet place-modal place-detail-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="place-detail-title"
        data-testid="place-detail-modal"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header detail-header">
          <h2 className="modal-title detail-header-title" id="place-detail-title">
            <span className="detail-header-pin" aria-hidden="true">
              <PinIcon size={20} />
            </span>
            <span className="detail-header-name">{title}</span>
          </h2>
          <div className="detail-header-actions">
            <button
              type="button"
              className="detail-edit-btn"
              onClick={() => onEdit(place)}
              aria-label={`${title} 수정 · 메모`}
            >
              <PencilIcon size={14} /> 수정
            </button>
            <button type="button" className="icon-btn detail-close-btn" onClick={onClose} aria-label="상세 보기 닫기">
              <CloseIcon size={15} />
            </button>
          </div>
        </div>

        <div className="modal-body detail-body" ref={bodyRef}>
          <div className="detail-media">
            {imageSrc && !imgError ? (
              <img
                className="detail-img"
                src={imageSrc}
                alt={place.title}
                draggable={false}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
              />
            ) : (
              <CoverFallback category={place.category} title={place.title} className="detail-img cover-fallback" />
            )}
            <button
              type="button"
              className={`photo-check photo-check--detail${isVisited ? ' is-visited' : ' is-wish'}`}
              aria-pressed={isVisited}
              aria-label={isVisited ? `${title} 다녀온 곳 해제` : `${title} 다녀온 곳으로 표시`}
              title={isVisited ? '다녀온 곳 해제' : '다녀온 곳으로 표시'}
              onClick={() => onToggleVisited(place.id)}
            >
              {isVisited && <CheckIcon size={18} strokeWidth={2.6} />}
            </button>
          </div>

          <div className="tag-row detail-tags">
            <RegionMapButton place={place} />
            {place.category && <span className="tag tag-category">{place.category}</span>}
            {isVisited && <span className="tag tag-visited">{visitedLabel}</span>}
            {place.room_id && place.author_name && (
              <span className="tag tag-author" data-testid="author-tag">
                <UserIcon size={11} /> {place.author_name} 님이 담음
              </span>
            )}
          </div>

          <h3 className="detail-title">{title}</h3>
          {summary && <p className="detail-summary">{summary}</p>}

          {memo && (
            <div className="detail-memo">
              <span className="detail-memo-label">
                <PencilIcon size={13} /> 내 메모
              </span>
              <p className="detail-memo-text">{memo}</p>
            </div>
          )}
        </div>

        <div className="modal-footer detail-footer">
          {hasPhone && (
            <a className="btn detail-phone-btn" href={phoneHref} data-testid="detail-phone-link">
              <PhoneIcon size={15} /> {phoneLabel}
            </a>
          )}
          {hasLink ? (
            <a
              className={`btn detail-link-btn link-btn-${linkInfo.kind}`}
              href={linkUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {linkInfo.label}
            </a>
          ) : !hasPhone ? (
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              닫기
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
