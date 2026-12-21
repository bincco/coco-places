import { useEffect, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { Place } from '../types'
import { formatDistance } from '../lib/geo'
import { inferRegionFromAddress } from '../lib/kakao'
import { CoverFallback } from './CoverFallback'
import { CheckIcon, CloseIcon, PinIcon } from './Icons'

function formatVisitedDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}. 방문`
}

export interface PlaceAlbumItemProps {
  place: Place
  /** 가까운 순 정렬 중일 때 내 위치에서의 거리(m). null 이면 배지 숨김 */
  distanceM?: number | null
  /** 타일 오른쪽 위 원형 체크 버튼 — 누르면 바로 가볼 곳 ⇄ 다녀온 곳 */
  onToggleVisited?: (id: string) => void
  /** 타일을 누르면 상세 보기 모달 열기 — 편집 모드에서는 열리지 않음 */
  onOpenDetail: (place: Place) => void
  /** 꾹 누르기 편집 모드 */
  editing?: boolean
  /** 이 타일을 드래그로 옮기는 중 */
  dragging?: boolean
  /** 이 타일의 ✕ 삭제 확인 UI 표시 중 */
  confirmingDelete?: boolean
  onRequestDelete?: (place: Place) => void
  onConfirmDelete?: () => void
  onCancelDelete?: () => void
  onCardPointerDown?: (e: ReactPointerEvent<HTMLElement>, place: Place) => void
  registerCard?: (id: string, el: HTMLElement | null) => void
}

/**
 * ▦ 앨범 보기 정사각 타일 — 인스타 피드/갤러리 스타일.
 * 사진 아래 그라데이션 위에 장소명 1줄, 왼쪽 위에 상태 점 + 지역 배지를 작게 표시합니다.
 * 타일을 누르면 상세 보기 모달(onOpenDetail), 꾹 누르면 다른 보기와 같은 편집 모드로 들어갑니다.
 */
export function PlaceAlbumItem({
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
}: PlaceAlbumItemProps) {
  const [imgError, setImgError] = useState(false)
  const imageSrc = place.image_url.trim()
  const isVisited = place.status === 'visited'
  const regionLabel = place.region ? (inferRegionFromAddress(place.region) || place.region).trim() : ''

  useEffect(() => {
    setImgError(false)
  }, [imageSrc])

  const tileClass = [
    'place-card',
    'place-card--album',
    isVisited ? 'is-visited' : 'is-wish',
    editing ? 'is-editing' : '',
    dragging ? 'is-dragging' : '',
    confirmingDelete ? 'is-confirming-delete' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <article
      ref={(el) => registerCard?.(place.id, el)}
      data-place-id={place.id}
      className={tileClass}
      onPointerDown={(e) => onCardPointerDown?.(e, place)}
      onDragStart={(e) => {
        if (editing) e.preventDefault()
      }}
      onClick={() => {
        if (editing) return
        onOpenDetail(place)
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
          <CloseIcon size={11} strokeWidth={2.4} />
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

      <div className="album-media">
        {imageSrc && !imgError ? (
          <img
            className="album-img"
            src={imageSrc}
            alt={place.title}
            loading="lazy"
            draggable={false}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
          />
        ) : (
          <CoverFallback category={place.category} title={place.title} className="album-img cover-fallback" />
        )}
      </div>

      {!editing && (
        <span className={`album-badge${isVisited ? ' is-visited' : ' is-wish'}`}>
          <PinIcon size={11} className="album-pin" />
          {regionLabel && <span className="album-region">{regionLabel}</span>}
        </span>
      )}

      {!editing && onToggleVisited && (
        <button
          type="button"
          className={`photo-check photo-check--album${isVisited ? ' is-visited' : ' is-wish'}`}
          aria-pressed={isVisited}
          aria-label={isVisited ? `${place.title} 다녀온 곳 해제` : `${place.title} 다녀온 곳으로 표시`}
          title={isVisited ? '다녀온 곳 해제' : '다녀온 곳으로 표시'}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onToggleVisited(place.id)
          }}
        >
          {isVisited && <CheckIcon size={15} strokeWidth={2.6} />}
        </button>
      )}

      <div className="album-caption">
        {distanceM !== null && Number.isFinite(distanceM) && (
          <span className="album-distance" data-testid="distance-badge" title="내 위치에서의 직선 거리">
            <PinIcon size={9} strokeWidth={2} /> {formatDistance(distanceM)}
          </span>
        )}
        {isVisited && (
          <span className="album-visited-date" data-testid="visited-date-badge">
            {formatVisitedDate(place.visited_at) || '방문함'}
          </span>
        )}
        <span className="album-title">{place.title}</span>
      </div>
    </article>
  )
}
