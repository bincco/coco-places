import { useEffect, useRef, useState } from 'react'
import type { Place } from '../types'
import type { SharedPlace } from '../lib/share'
import { getLinkButtonInfo } from '../lib/mapLinks'
import { inferRegionFromAddress } from '../lib/kakao'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import { CoverFallback } from './CoverFallback'
import { CloseIcon, LinkIcon, PinIcon, PlusIcon, TagIcon } from './Icons'

interface ShareCardModalProps {
  /** `?share=...` 링크에서 읽은 공유 장소. null 이면 닫힘 */
  shared: SharedPlace | null
  /** 이미 내 코코플레이스에 담겨 있는 같은 장소 (없으면 null) */
  duplicate: Place | null
  onClose: () => void
  /** `내 코코플레이스에 담기` */
  onImport: (shared: SharedPlace) => void
  /** 중복일 때 — 내 목록에서 그 장소의 상세 보기 열기 */
  onOpenExisting?: (place: Place) => void
}

/**
 * 💌 공유 카드 모달 — `?share=...` 링크로 들어왔을 때 열리는 폴라로이드 스타일 카드.
 * 공유받은 공개 정보만 보여 주고, `내 코코플레이스에 담기` 한 번으로 내 가볼 곳에 저장한다(중복 체크 포함).
 */
export function ShareCardModal({ shared, duplicate, onClose, onImport, onOpenExisting }: ShareCardModalProps) {
  const open = shared !== null
  const sheetRef = useRef<HTMLDivElement | null>(null)
  const [imgError, setImgError] = useState(false)

  useEffect(() => {
    setImgError(false)
  }, [shared?.title, shared?.image_url])

  useBodyScrollLock(open)
  useSwipeToDismiss(sheetRef, open, onClose)
  useVisualViewportFit(open, sheetRef)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!shared) return null

  const region = shared.region ? (inferRegionFromAddress(shared.region) || shared.region).trim() : ''
  const linkInfo = shared.url ? getLinkButtonInfo(shared.url) : null
  const hasLink = Boolean(shared.url) && linkInfo !== null && !linkInfo.disabled

  return (
    <div
      className="modal-backdrop open"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="modal-sheet share-card-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-card-heading"
        data-testid="share-card-modal"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header detail-header">
          <h2 className="modal-title modal-title--icon" id="share-card-heading">
            <LinkIcon size={17} /> 공유받은 장소
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="공유 카드 닫기" data-testid="share-card-close">
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="modal-body share-card-body">
          <article className="share-polaroid" data-testid="share-polaroid">
            <div className="share-polaroid-photo">
              {shared.image_url && !imgError ? (
                <img
                  className="share-polaroid-img"
                  src={shared.image_url}
                  alt={shared.title}
                  draggable={false}
                  referrerPolicy="no-referrer"
                  onError={() => setImgError(true)}
                />
              ) : (
                <CoverFallback
                  category={shared.category}
                  title={shared.title}
                  className="share-polaroid-img cover-fallback"
                />
              )}
            </div>

            <div className="share-polaroid-caption">
              <div className="tag-row share-polaroid-tags">
                {region && (
                  <span className="tag tag-region">
                    <PinIcon size={11} /> {region}
                  </span>
                )}
                {shared.category && <span className="tag tag-category">{shared.category}</span>}
              </div>
              <h3 className="share-polaroid-title">{shared.title}</h3>
              {shared.summary && <p className="share-polaroid-summary">{shared.summary}</p>}
              {shared.tags.length > 0 && (
                <div className="tag-row share-polaroid-practical">
                  {shared.tags.map((tag) => (
                    <span key={tag} className="tag tag-practical">
                      <TagIcon size={10} /> {tag}
                    </span>
                  ))}
                </div>
              )}
              <div className="share-polaroid-brand" aria-hidden="true">
                <span className="share-polaroid-brand-mark">
                  <PinIcon size={12} />
                </span>
                코코플레이스
              </div>
            </div>
          </article>

          {duplicate ? (
            <p className="share-card-note is-duplicate" data-testid="share-card-duplicate">
              이미 내 코코플레이스에 담겨 있어요.
            </p>
          ) : (
            <p className="share-card-note">이 장소를 내 코코플레이스에 담아 둘까요?</p>
          )}

          <div className="share-card-actions">
            {duplicate && onOpenExisting ? (
              <>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => onOpenExisting(duplicate)}
                  data-testid="share-card-open-existing"
                >
                  내 목록에서 보기
                </button>
                <button type="button" className="btn btn-key" onClick={onClose} data-testid="share-card-close-dup">
                  확인
                </button>
              </>
            ) : (
              <>
                {hasLink && (
                  <a
                    className="btn btn-ghost share-card-link"
                    href={shared.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {linkInfo?.label ?? '원본 보기'}
                  </a>
                )}
                <button
                  type="button"
                  className="btn btn-key share-card-import-btn"
                  data-testid="share-card-import"
                  onClick={() => onImport(shared)}
                >
                  <PlusIcon size={15} strokeWidth={2.2} /> 내 코코플레이스에 담기
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
