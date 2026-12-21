import { useEffect, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { Place } from '../types'
import { getLinkButtonInfo, getPlaceLinkUrl } from '../lib/mapLinks'
import { formatDistance } from '../lib/geo'
import { CoverFallback } from './CoverFallback'
import { RegionMapButton } from './MapPicker'
import { CheckIcon, CloseIcon, PinIcon } from './Icons'

export interface PlaceListItemProps {
  place: Place
  /** 가까운 순 정렬 중일 때 내 위치에서의 거리(m). null 이면 배지 숨김 */
  distanceM?: number | null
  /** 카드 보기와 같은 원탭 토글 — 누르면 바로 가볼 곳 ⇄ 다녀온 곳 */
  onToggleVisited?: (id: string) => void
  /** 본문(제목·요약·썸네일)을 누르면 상세 보기 모달 열기 — 편집 모드에서는 열리지 않음 */
  onOpenDetail: (place: Place) => void
  /** 꾹 누르기 편집 모드 */
  editing?: boolean
  /** 이 행을 드래그로 옮기는 중 */
  dragging?: boolean
  /** 이 행의 ✕ 삭제 확인 UI 표시 중 */
  confirmingDelete?: boolean
  onRequestDelete?: (place: Place) => void
  onConfirmDelete?: () => void
  onCancelDelete?: () => void
  onCardPointerDown?: (e: ReactPointerEvent<HTMLElement>, place: Place) => void
  registerCard?: (id: string, el: HTMLElement | null) => void
}

/**
 * ☰ 리스트 보기 한 줄 — 다이어리/키즈노트 스타일의 고밀도 목록.
 * 왼쪽: 상태별 핀 점 + 지역명(누르면 지도 4종 선택 팝업) · 가운데: 제목 1줄 + 요약 2줄 + 카테고리·링크 · 오른쪽: 정사각 썸네일.
 * 편집 모드(꾹 누르기)에서는 카드 보기와 똑같이 ✕ 삭제·드래그 순서 변경이 동작합니다.
 */
export function PlaceListItem({
  place,
  distanceM = null,
  onToggleVisited,
  onOpenDetail,
  editing = false,
  dragging = false,
  confirmingDelete = false,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
  onCardPointerDown,
  registerCard,
}: PlaceListItemProps) {
  const [imgError, setImgError] = useState(false)
  const imageSrc = place.image_url.trim()
  const isVisited = place.status === 'visited'
  const linkUrl = getPlaceLinkUrl(place)
  const linkInfo = getLinkButtonInfo(linkUrl)
  const hasLink = Boolean(linkUrl) && !linkInfo.disabled
  // 요약이 비어 있으면 사용자가 적은 메모를 대신 2줄 요약으로 보여 준다
  const description = (place.summary.trim() || place.memo.trim())
  const hasMeta = Boolean(place.category) || hasLink || (distanceM !== null && Number.isFinite(distanceM))

  useEffect(() => {
    setImgError(false)
  }, [imageSrc])

  const rowClass = [
    'place-card',
    'place-card--list',
    isVisited ? 'is-visited' : 'is-wish',
    editing ? 'is-editing' : '',
    dragging ? 'is-dragging' : '',
    confirmingDelete ? 'is-confirming-delete' : '',
  ]
    .filter(Boolean)
    .join(' ')

  const openDetail = () => {
    if (editing) return
    onOpenDetail(place)
  }

  return (
    <article
      ref={(el) => registerCard?.(place.id, el)}
      data-place-id={place.id}
      className={rowClass}
      onPointerDown={(e) => onCardPointerDown?.(e, place)}
      onDragStart={(e) => {
        if (editing) e.preventDefault()
      }}
    >
      {editing && (
        <button
          type="button"
          className="card-remove-btn"
          aria-label={`${place.title} 삭제`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onRequestDelete?.(place)
          }}
        >
          <CloseIcon size={12} strokeWidth={2.4} />
        </button>
      )}

      {confirmingDelete && (
        <div
          className="card-delete-confirm"
          role="alertdialog"
          aria-label={`${place.title} 삭제 확인`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <p className="card-delete-title">
            <span className="card-delete-name">「{place.title}」</span>
            <br />
            삭제할까요?
          </p>
          <div className="card-delete-actions">
            <button type="button" className="card-delete-cancel-btn" onClick={onCancelDelete}>
              취소
            </button>
            <button type="button" className="card-delete-confirm-btn" onClick={onConfirmDelete}>
              삭제
            </button>
          </div>
        </div>
      )}

      <RegionMapButton place={place} variant="list" />

      <div className="list-main" onClick={openDetail}>
        <h3 className="list-title">{place.title}</h3>
        {description && <p className="list-summary">{description}</p>}
        {hasMeta && (
          <div className="list-meta">
            {distanceM !== null && Number.isFinite(distanceM) && (
              <span className="tag tag-distance list-distance" data-testid="distance-badge" title="내 위치에서의 직선 거리">
                <PinIcon size={10} /> {formatDistance(distanceM)}
              </span>
            )}
            {place.category && <span className="tag list-cat">{place.category}</span>}
            {hasLink && (
              <a
                className={`link-btn link-btn-${linkInfo.kind} list-link`}
                href={linkUrl}
                target="_blank"
                rel="noopener noreferrer"
                tabIndex={editing ? -1 : undefined}
                onClick={(e) => {
                  e.stopPropagation()
                  if (editing) e.preventDefault()
                }}
              >
                {linkInfo.label}
              </a>
            )}
          </div>
        )}
      </div>

      <div className="list-thumb-wrap">
        <div className="list-thumb" onClick={openDetail}>
          {imageSrc && !imgError ? (
            <img
              className="list-thumb-img"
              src={imageSrc}
              alt={place.title}
              loading="lazy"
              draggable={false}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
            />
          ) : (
            <CoverFallback category={place.category} title={place.title} className="list-thumb-img cover-fallback" />
          )}
        </div>
        {!editing && onToggleVisited && (
          <button
            type="button"
            className={`photo-check photo-check--list${isVisited ? ' is-visited' : ' is-wish'}`}
            aria-pressed={isVisited}
            aria-label={isVisited ? `${place.title} 다녀온 곳 해제` : `${place.title} 다녀온 곳으로 표시`}
            title={isVisited ? '다녀온 곳 해제' : '다녀온 곳으로 표시'}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              onToggleVisited(place.id)
            }}
          >
            {isVisited && <CheckIcon size={13} strokeWidth={2.6} />}
          </button>
        )}
      </div>
    </article>
  )
}
