import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import type { Room } from '../types'
import { AlertIcon, CloseIcon } from './Icons'

interface RoomRemoveModalProps {
  open: boolean
  room: Room | null
  /** owner → 방 삭제, member → 방 나가기 */
  action: 'delete' | 'leave'
  onClose: () => void
  /** 실제 삭제/나가기 실행 — 성공하면 App 이 모달을 닫고 방 목록·토스트를 갱신한다 */
  onConfirm: () => Promise<{ error: string | null }>
}

/**
 * 공유방 삭제·나가기 확인 창 — 방 목록 스와이프 버튼과 모임방 바 × 버튼이 함께 쓴다.
 * 방장이면 「「방이름」 공유방을 삭제할까요?」, 참여자면 「「방이름」 공유방에서 나갈까요?」.
 */
export function RoomRemoveModal({ open, room, action, onClose, onConfirm }: RoomRemoveModalProps) {
  useBodyScrollLock(open)
  const sheetRef = useRef<HTMLDivElement | null>(null)
  useSwipeToDismiss(sheetRef, open, onClose)
  useVisualViewportFit(open, sheetRef)

  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  // 열릴 때마다 초기화 (다른 방을 다시 눌렀을 때 이전 오류가 남지 않게)
  useLayoutEffect(() => {
    if (!open) return
    setBusy(false)
    setNotice(null)
  }, [open, room?.id, action])

  // Esc 로 닫기 (처리 중에는 닫지 않는다)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, busy, onClose])

  if (!open || !room) return null

  const isDelete = action === 'delete'
  const roomName = room.name?.trim() || '공유방'
  const message = isDelete ? `「${roomName}」 공유방을 삭제할까요?` : `「${roomName}」 공유방에서 나갈까요?`
  const subtext = isDelete
    ? '방의 장소와 멤버가 모두 사라져요. 되돌릴 수 없어요.'
    : '방에 남긴 내 장소는 그대로 남아요.'

  const handleConfirm = async () => {
    if (busy) return
    setBusy(true)
    setNotice(null)
    try {
      const result = await onConfirm()
      if (result.error) {
        setNotice(result.error)
        return
      }
      // 성공하면 App 이 모달을 닫고 방 목록을 갱신한다
    } catch (err) {
      console.warn('[코코플레이스] 공유방 삭제/나가기 실패:', err)
      setNotice(isDelete ? '공유방을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.' : '공유방에서 나가지 못했어요. 잠시 후 다시 시도해 주세요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="modal-backdrop open"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <div
        className="modal-sheet confirm-sheet room-remove-sheet"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="room-remove-title"
        aria-describedby="room-remove-message"
        ref={sheetRef}
        data-testid="room-remove-modal"
        data-action={action}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title modal-title--icon danger-text" id="room-remove-title">
            <AlertIcon size={18} />
            {isDelete ? '공유방 삭제' : '공유방 나가기'}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기" disabled={busy}>
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="modal-body room-remove-body">
          <p className="room-remove-message" id="room-remove-message" data-testid="room-remove-message">
            {message}
          </p>
          <p className="room-remove-sub">{subtext}</p>

          {notice && (
            <p className="login-notice login-notice--error" role="alert" aria-live="assertive">
              {notice}
            </p>
          )}
        </div>

        <div className="modal-footer">
          <div className="modal-footer-right">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onClose}
              disabled={busy}
              data-testid="room-remove-cancel"
            >
              취소
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => void handleConfirm()}
              disabled={busy}
              data-testid="room-remove-confirm"
            >
              {busy
                ? isDelete
                  ? '삭제하는 중…'
                  : '나가는 중…'
                : isDelete
                  ? '삭제'
                  : '나가기'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
