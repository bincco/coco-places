import { useEffect, useMemo, useRef, useState } from 'react'
import type { Place, Room } from '../types'
import { findSamePlace } from '../lib/placeTransfer'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import { CoverFallback } from './CoverFallback'
import { CheckIcon, CloseIcon, DownloadIcon } from './Icons'

interface RoomImportModalProps {
  open: boolean
  /** 지금 보고 있는 공유방 — 고른 내 장소들이 이 방으로 복사된다 */
  room: Room | null
  /** 내 장소(개인) 목록 — 가져올 후보 */
  myPlaces: Place[]
  /** 이 공유방에 이미 있는 장소 — 같은 곳은 `이미 담김`으로 비활성 */
  roomPlaces: Place[]
  onClose: () => void
  /** 고른 내 장소 id 들을 이 공유방에 복사해 담는다 */
  onImport: (roomId: string, placeIds: string[]) => void
}

/**
 * 내 장소에서 가져오기 — 공유방 화면에서 내가 모아 둔 장소를 체크박스로 여러 개 골라
 * 한꺼번에 이 공유방에 복사해 담는 작은 시트.
 */
export function RoomImportModal({ open, room, myPlaces, roomPlaces, onClose, onImport }: RoomImportModalProps) {
  const [selected, setSelected] = useState<string[]>([])
  const sheetRef = useRef<HTMLDivElement | null>(null)

  // 열림/방 변경 시 선택 초기화
  useEffect(() => {
    if (!open) setSelected([])
  }, [open])

  useEffect(() => {
    setSelected([])
  }, [room?.id])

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

  // 이 공유방에 이미 같은 장소가 있는 내 장소 id — 비활성으로 보여 준다
  const duplicateIds = useMemo(() => {
    const dups = new Set<string>()
    for (const place of myPlaces) {
      if (findSamePlace(roomPlaces, place)) dups.add(place.id)
    }
    return dups
  }, [myPlaces, roomPlaces])

  const selectableIds = useMemo(
    () => myPlaces.filter((place) => !duplicateIds.has(place.id)).map((place) => place.id),
    [myPlaces, duplicateIds],
  )

  if (!open || !room) return null

  const selectableSet = new Set(selectableIds)
  const validSelected = selected.filter((id) => selectableSet.has(id))
  const allSelected = selectableIds.length > 0 && validSelected.length === selectableIds.length

  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]))
  }

  const toggleAll = () => {
    setSelected(allSelected ? [] : [...selectableIds])
  }

  const submit = () => {
    if (validSelected.length === 0) return
    onImport(room.id, validSelected)
    setSelected([])
  }

  return (
    <div
      className="modal-backdrop open"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="modal-sheet room-import-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="room-import-title"
        data-testid="room-import-modal"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title modal-title--icon" id="room-import-title">
            <DownloadIcon size={18} /> 내 장소에서 가져오기
          </h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="내 장소 가져오기 닫기"
            data-testid="room-import-close"
          >
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="modal-body room-import-body">
          <p className="room-import-sub" data-testid="room-import-context">
            <span className="room-import-badge">
              <span className="room-import-badge-emoji" aria-hidden="true">
                {room.emoji || '👥'}
              </span>
              <span className="room-import-badge-name">{room.name}</span>
            </span>
            에 담을 내 장소를 골라 주세요. 고른 곳은 이 공유방에 복사돼 함께 보여요.
          </p>

          {myPlaces.length === 0 ? (
            <div className="room-import-empty" data-testid="room-import-empty">
              <span className="room-import-empty-icon" aria-hidden="true">
                <DownloadIcon size={26} />
              </span>
              <p className="room-import-empty-title">내 장소에 아직 담아 둔 곳이 없어요</p>
              <p className="room-import-empty-desc">
                모아보기에서 장소를 먼저 담은 뒤 다시 가져와 보세요.
              </p>
            </div>
          ) : (
            <>
              <div className="room-import-toolbar">
                <span className="room-import-count" data-testid="room-import-count">
                  내 장소 {myPlaces.length}곳
                  {duplicateIds.size > 0 ? ` · 이미 담김 ${duplicateIds.size}곳` : ''}
                </span>
                <button
                  type="button"
                  className="room-import-all"
                  data-testid="room-import-all"
                  disabled={selectableIds.length === 0}
                  onClick={toggleAll}
                >
                  {allSelected ? '선택 해제' : '전체 선택'}
                </button>
              </div>

              <div className="room-import-list" role="group" aria-label="가져올 내 장소">
                {myPlaces.map((place) => {
                  const duplicate = duplicateIds.has(place.id)
                  const checked = validSelected.includes(place.id)
                  const img = place.image_url.trim()
                  const meta = [place.region, place.category].filter(Boolean).join(' · ') || '주소 없음'
                  return (
                    <button
                      key={place.id}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      className="room-import-row"
                      disabled={duplicate}
                      data-testid={`room-import-row-${place.id}`}
                      data-duplicate={duplicate ? 'true' : 'false'}
                      onClick={() => toggle(place.id)}
                    >
                      <span className="pick-box" aria-hidden="true">
                        {checked && <CheckIcon size={12} strokeWidth={2.8} />}
                      </span>
                      <span className="room-import-thumb" aria-hidden="true">
                        {img ? (
                          <img src={img} alt="" referrerPolicy="no-referrer" loading="lazy" />
                        ) : (
                          <CoverFallback category={place.category} title={place.title} className="room-import-fallback" />
                        )}
                      </span>
                      <span className="room-import-text">
                        <span className="room-import-name">{place.title}</span>
                        <span className="room-import-meta">{meta}</span>
                      </span>
                      {duplicate && (
                        <span className="room-import-dup" data-testid={`room-import-dup-${place.id}`}>
                          이미 담김
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </>
          )}
        </div>

        <div className="modal-footer room-import-footer">
          <div className="modal-footer-right">
            <button type="button" className="btn btn-ghost" onClick={onClose} data-testid="room-import-cancel">
              취소
            </button>
            <button
              type="button"
              className="btn btn-key"
              data-testid="room-import-submit"
              disabled={validSelected.length === 0}
              onClick={submit}
            >
              {validSelected.length > 0 ? `${validSelected.length}곳 담기` : '담기'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
