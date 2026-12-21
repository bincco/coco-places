import { useEffect, useRef, useState } from 'react'
import type { Place } from '../types'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import { CloseIcon, PencilIcon } from './Icons'

interface QuickReviewModalProps {
  /** 한줄평을 남길 장소. null 이면 닫힘 */
  place: Place | null
  onClose: () => void
  /** 저장 시 해당 장소의 memo · updated_at 을 갱신한다 */
  onSave: (id: string, memo: string) => void
}

/**
 * ✓ 다녀온 곳 체크 토스트의 `✏️ 한줄평` 버튼으로 여는 작고 가벼운 한줄평 입력 팝업.
 * 기존 place.memo 가 있으면 기본값으로 채워 두어 기존 메모를 실수로 날리지 않게 한다.
 * `저장` · `취소` · `Esc` · 배경 클릭으로 닫힌다.
 */
export function QuickReviewModal({ place, onClose, onSave }: QuickReviewModalProps) {
  const open = place !== null
  const placeId = place?.id ?? null
  const initialMemo = place?.memo ?? ''
  const [memo, setMemo] = useState(initialMemo)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const sheetRef = useRef<HTMLDivElement | null>(null)

  // 팝업이 열릴 때(장소가 바뀔 때) 기존 메모를 기본값으로 채운다
  useEffect(() => {
    if (placeId === null) return
    setMemo(initialMemo)
  }, [placeId, initialMemo])

  // 열리면 입력칸으로 포커스 (바로 타이핑할 수 있게)
  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => inputRef.current?.focus(), 80)
    return () => window.clearTimeout(timer)
  }, [open, placeId])

  // iOS Safari 뒷페이지 스크롤 완전 잠금 (참조 카운트 — 모달 전환 시 스크롤 위치 유지)
  useBodyScrollLock(open)
  // 헤더·그랩 핸들에서 아래로 쓸어내리면 닫기 (입력칸 textarea 는 제스처를 방해하지 않는다)
  useSwipeToDismiss(sheetRef, open, onClose)
  // iOS 키보드가 올라와도 입력칸이 가려지지 않게 보이는 영역에 맞춘다 (+ 포커스 시 입력칸을 가운데로)
  useVisualViewportFit(open, sheetRef)

  // Esc 닫기
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  if (!place) return null

  const title = place.title.trim() || '이 장소'

  const handleSave = () => {
    onSave(place.id, memo.trim())
  }

  return (
    <div
      className="modal-backdrop quick-review-backdrop open"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="modal-sheet quick-review-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-review-title"
        data-testid="quick-review-modal"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header quick-review-header">
          <h2 className="modal-title quick-review-title" id="quick-review-title">
            <span className="quick-review-emoji" aria-hidden="true">
              <PencilIcon size={18} />
            </span>
            <span className="quick-review-title-text">「{title}」 어땠나요?</span>
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="한줄평 닫기">
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="modal-body quick-review-body">
          <textarea
            ref={inputRef}
            id="quick-review-input"
            className="quick-review-input"
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                handleSave()
              }
            }}
            placeholder="예: 아기의자 있고 크림파스타가 맛있었어요"
            rows={3}
            aria-label="한줄평 입력"
          />
          <p className="quick-review-hint">저장하면 이 장소의 내 메모에 남아요</p>
        </div>

        <div className="modal-footer quick-review-footer">
          <div className="modal-footer-right">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              취소
            </button>
            <button type="button" className="btn btn-key" onClick={handleSave}>
              저장
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
