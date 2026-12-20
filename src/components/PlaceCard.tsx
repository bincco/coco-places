import { useEffect, useState } from 'react'
import type { Place } from '../types'
import { getLinkButtonInfo, getPlaceLinkUrl } from '../lib/mapLinks'
import { CoverFallback } from './CoverFallback'
import { RegionMapButton } from './MapPicker'

interface PlaceCardProps {
  place: Place
  onToggleVisited: (id: string) => void
  onEdit: (place: Place) => void
}

function formatVisitedDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}. 방문`
}

export function PlaceCard({ place, onToggleVisited, onEdit }: PlaceCardProps) {
  const [imgError, setImgError] = useState(false)
  const imageSrc = place.image_url.trim()
  const isVisited = place.status === 'visited'
  const linkUrl = getPlaceLinkUrl(place)
  const linkInfo = getLinkButtonInfo(linkUrl)

  useEffect(() => {
    setImgError(false)
  }, [imageSrc])

  return (
    <article className={`place-card${isVisited ? ' is-visited' : ''}`}>
      <div className="card-media">
        {imageSrc && !imgError ? (
          <img
            className="card-img"
            src={imageSrc}
            alt={place.title}
            loading="lazy" referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
          />
        ) : (
          <CoverFallback category={place.category} title={place.title} className="card-img cover-fallback" />
        )}
        <button
          type="button"
          className={`visit-toggle${isVisited ? ' visited' : ''}`}
          aria-pressed={isVisited}
          aria-label={isVisited ? `${place.title} 다녀온 곳 해제` : `${place.title} 다녀온 곳으로 표시`}
          onClick={(e) => {
            e.stopPropagation()
            onToggleVisited(place.id)
          }}
        >
          <span aria-hidden="true">{isVisited ? '✓' : '+'}</span>
          다녀온 곳
        </button>
      </div>

      <div className="card-body">
        <div className="tag-row">
          {place.region && <RegionMapButton place={place} />}
          {place.category && <span className="tag tag-category">{place.category}</span>}
          {isVisited && <span className="tag tag-visited">{formatVisitedDate(place.visited_at) || '방문함'}</span>}
        </div>
        <h3 className="card-title">{place.title}</h3>
        {place.summary && <p className="card-summary">{place.summary}</p>}

        <div className="card-meta">
          {linkUrl && !linkInfo.disabled ? (
            <a
              className={`link-btn link-btn-${linkInfo.kind}`}
              href={linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
            >
              {linkInfo.label}
            </a>
          ) : (
            <span className="link-btn disabled" aria-disabled="true">
              {linkInfo.label}
            </span>
          )}
          <button type="button" className="edit-btn" onClick={() => onEdit(place)}>
            ✏️ 수정/메모
          </button>
        </div>
      </div>
    </article>
  )
}
