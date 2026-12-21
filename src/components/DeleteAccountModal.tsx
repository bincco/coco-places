import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import { AlertIcon, CloseIcon } from './Icons'

interface DeleteAccountModalProps {
  open: boolean
  onClose: () => void
  /** `/api/delete-account` 호출 + 로컬 세션 정리까지 App 이 처리 — error 가 없으면 성공 */
  onConfirm: () => Promise<{ error: string | null }>
}

export function DeleteAccountModal({ open, onClose, onConfirm }: DeleteAccountModalProps) {
  // iOS Safari 뒷페이지 스크롤 완전 잠금
  useBodyScrollLock(open)
  const sheetRef = useRef<HTMLDivElement | null>(null)
  // 헤더·그랩 핸들(또는 맨 위 본문)에서 아래로 쓸어내리면 닫기
  useSwipeToDismiss(sheetRef, open, onClose)
  // iOS 키보드가 올라와도 모달이 가려지지 않게 보이는 영역에 맞춘다
  useVisualViewportFit(open, sheetRef)

  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  // 열릴 때마다 초기화
  useLayoutEffect(() => {
    if (!open) return
    setBusy(false)
    setNotice(null)
  }, [open])

  // Esc 로 닫기 (처리 중에는 닫지 않는다)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, busy, onClose])

  if (!open) return null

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
      // 성공하면 App 이 모달을 닫고 토스트를 띄운다
    } catch (err) {
      console.warn('[코코플레이스] 회원 탈퇴 실패:', err)
      setNotice('회원 탈퇴에 실패했어요. 잠시 후 다시 시도해 주세요.')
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
        className="modal-sheet confirm-sheet"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-account-title"
        aria-describedby="delete-account-desc"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title modal-title--icon danger-text" id="delete-account-title">
            <AlertIcon size={18} />
            회원 탈퇴
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기" disabled={busy}>
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="modal-body delete-account-body">
          <p className="delete-account-desc" id="delete-account-desc">
            저장된 클라우드 장소와 계정이 모두 삭제되며 복구할 수 없어요. 정말 탈퇴할까요?
          </p>
          <ul className="delete-account-list">
            <li>클라우드에 저장한 장소·메모·사진 URL이 모두 삭제돼요.</li>
            <li>이 이메일로 만든 계정이 완전히 삭제되고 다시 로그인할 수 없어요.</li>
            <li>이 기기에 남아 있는 장소 목록은 그대로 남아요.</li>
          </ul>

          {notice && (
            <p className="login-notice login-notice--error" role="alert" aria-live="assertive">
              {notice}
            </p>
          )}
        </div>

        <div className="modal-footer">
          <div className="modal-footer-right">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              취소
            </button>
            <button type="button" className="btn btn-danger" onClick={handleConfirm} disabled={busy}>
              {busy ? '탈퇴 처리 중…' : '회원 탈퇴'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
