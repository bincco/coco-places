import { useEffect, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { Place, VoteKind } from '../types'
import type { VoteStats } from '../lib/votes'
import { getLinkButtonInfo, getPlaceLinkUrl } from '../lib/mapLinks'
import { formatDistance } from '../lib/geo'
import { visitBadgeLabel } from '../lib/visits'
import { normalizeTags } from '../lib/tags'
import { CoverFallback } from './CoverFallback'
import { RegionMapButton } from './MapPicker'
import { CloseIcon, PinIcon, RepeatIcon, UserIcon } from './Icons'
import { VisitStamp } from './VisitStamp'

interface PlaceCardProps {
  place: Place
  /** 가까운 순 정렬 중일 때 내 위치에서의 거리(m). null 이면 배지 숨김 */
  distanceM?: number | null
  onToggleVisited: (id: string) => void
  /** 카드 본문(사진·제목·요약)을 누르면 상세 보기 모달 열기 — 편집 모드에서는 열리지 않음 */
  onOpenDetail: (place: Place) => void
  /** 꾹 누르기 편집 모드 */
  editing?: boolean
  /** 이 카드를 드래그로 옮기는 중 */
  dragging?: boolean
  /** 이 카드의 ✕ 삭제 확인 UI 표시 중 */
  confirmingDelete?: boolean
  onRequestDelete?: (place: Place) => void
  onConfirmDelete?: () => void
  onCancelDelete?: () => void
  onCardPointerDown?: (e: ReactPointerEvent<HTMLElement>, place: Place) => void
  registerCard?: (id: string, el: HTMLElement | null) => void
  /** 공유방 투표 집계 — null 이면(내 장소) 투표 버튼을 숨긴다 */
  voteStats?: VoteStats | null
  /** `가고 싶어요 👍` / `패스 🤔` 토글 — 같은 버튼을 다시 누르면 취소 */
  onVote?: (vote: VoteKind) => void
}

export function PlaceCard({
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
  voteStats = null,
  onVote,
}: PlaceCardProps) {
  const [imgError, setImgError] = useState(false)
  const imageSrc = place.image_url.trim()
  const isVisited = place.status === 'visited'
  const linkUrl = getPlaceLinkUrl(place)
  const linkInfo = getLinkButtonInfo(linkUrl)
  // 1회면 `2026. 12. 21. 방문`, 2회 이상이면 `3번째 방문`
  const visitLabel = isVisited ? visitBadgeLabel(place) : ''
  // 카드가 복잡해지지 않게 실용 태그는 앞의 2개만 보여 주고 나머지는 개수로 알린다
  const cardTags = normalizeTags(place.tags)
  const visibleTags = cardTags.slice(0, 2)
  const moreTagCount = cardTags.length - visibleTags.length

  useEffect(() => {
    setImgError(false)
  }, [imageSrc])

  const cardClass = [
    'place-card',
    isVisited ? 'is-visited' : '',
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
      className={cardClass}
      onPointerDown={(e) => onCardPointerDown?.(e, place)}
      onClick={(e) => {
        // 편집 모드(꾹 누르기)에서는 상세 창을 열지 않는다
        if (editing) return
        // ✓ 체크·📍 지역·링크 등 내부 인터랙티브 요소는 각자 stopPropagation 으로 독립 동작
        if (e.target instanceof Element && e.target.closest('a, button')) return
        onOpenDetail(place)
      }}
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
          <CloseIcon size={14} strokeWidth={2.4} />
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

      <div className="card-media">
        {imageSrc && !imgError ? (
          <img
            className="card-img"
            src={imageSrc}
            alt={place.title}
            loading="lazy"
            draggable={false}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
          />
        ) : (
          <CoverFallback category={place.category} title={place.title} className="card-img cover-fallback" />
        )}
        {isVisited && (
          <span className="media-visited-badge" data-testid="visited-date-badge">
            {visitLabel || '방문함'}
          </span>
        )}
        {place.revisit === true && (
          <span className="media-revisit-badge" data-testid="revisit-badge">
            <RepeatIcon size={10} strokeWidth={2.2} /> 또 갈래
          </span>
        )}
        {!editing && (
          <VisitStamp
            title={place.title}
            visited={isVisited}
            variant="card"
            onToggle={() => {
              if (editing) return
              onToggleVisited(place.id)
            }}
          />
        )}
      </div>

      <div className="card-body">
        <div className="tag-row">
          {distanceM !== null && Number.isFinite(distanceM) && (
            <span className="tag tag-distance" data-testid="distance-badge" title="내 위치에서의 직선 거리">
              <PinIcon size={11} /> {formatDistance(distanceM)}
            </span>
          )}
          {place.region && <RegionMapButton place={place} />}
          {place.category && <span className="tag tag-category">{place.category}</span>}
          {visibleTags.map((tag) => (
            <span key={tag} className="tag tag-practical" data-testid="card-practical-tag">
              {tag}
            </span>
          ))}
          {moreTagCount > 0 && <span className="tag tag-practical-more">+{moreTagCount}</span>}
          {place.room_id && place.author_name && (
            <span className="tag tag-author" data-testid="author-tag">
              <UserIcon size={11} /> {place.author_name}
            </span>
          )}
        </div>
        <h3 className="card-title">{place.title}</h3>
        {place.summary && <p className="card-summary">{place.summary}</p>}

        {voteStats && onVote && !editing && (
          <div className="vote-row" role="group" aria-label="여기 갈래? 투표">
            <button
              type="button"
              className={`vote-btn vote-btn--want${voteStats.myVote === 'want' ? ' active' : ''}`}
              data-testid="vote-want"
              aria-pressed={voteStats.myVote === 'want'}
              title={voteStats.myVote === 'want' ? '가고 싶어요 취소' : '가고 싶어요에 투표'}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                onVote('want')
              }}
            >
              <span className="vote-emoji" aria-hidden="true">👍</span>
              <span className="vote-label">가고 싶어요</span>
              <span className="vote-count">{voteStats.want}</span>
            </button>
            <button
              type="button"
              className={`vote-btn vote-btn--pass${voteStats.myVote === 'pass' ? ' active' : ''}`}
              data-testid="vote-pass"
              aria-pressed={voteStats.myVote === 'pass'}
              title={voteStats.myVote === 'pass' ? '패스 취소' : '패스에 투표'}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                onVote('pass')
              }}
            >
              <span className="vote-emoji" aria-hidden="true">🤔</span>
              <span className="vote-label">패스</span>
              <span className="vote-count">{voteStats.pass}</span>
            </button>
          </div>
        )}

        {linkUrl && !linkInfo.disabled && (
          <div className="card-meta">
            <a
              className={`link-btn link-btn-${linkInfo.kind}`}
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
          </div>
        )}
      </div>
    </article>
  )
}
