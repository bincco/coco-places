import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import { CloseIcon, KeyIcon } from './Icons'

/** 'change' = 로그인한 계정 메뉴에서 비밀번호 변경 · 'recovery' = 비밀번호 찾기 메일 링크로 돌아와 새 비밀번호 설정 */
export type PasswordModalMode = 'change' | 'recovery'

interface ChangePasswordModalProps {
  open: boolean
  mode: PasswordModalMode
  onClose: () => void
  /** supabase.auth.updateUser({ password }) 실행 — error 가 없으면 성공 */
  onSubmit: (password: string) => Promise<{ error: string | null }>
  /** 새 비밀번호 설정에 성공했을 때 — App 이 토스트를 띄우고 모달을 닫는다 */
  onSuccess: (mode: PasswordModalMode) => void
}

const MIN_PASSWORD_LENGTH = 6

export function ChangePasswordModal({ open, mode, onClose, onSubmit, onSuccess }: ChangePasswordModalProps) {
  // iOS Safari 뒷페이지 스크롤 완전 잠금
  useBodyScrollLock(open)
  const sheetRef = useRef<HTMLDivElement | null>(null)
  // 헤더·그랩 핸들(또는 맨 위 본문)에서 아래로 쓸어내리면 닫기
  useSwipeToDismiss(sheetRef, open, onClose)
  // iOS 키보드가 올라와도 입력칸이 가려지지 않게 보이는 영역에 맞춘다
  useVisualViewportFit(open, sheetRef)

  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null)

  // 열릴 때마다 입력칸을 비운다
  useLayoutEffect(() => {
    if (!open) return
    setPassword('')
    setPasswordConfirm('')
    setShowPassword(false)
    setBusy(false)
    setNotice(null)
  }, [open, mode])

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

  const isRecovery = mode === 'recovery'

  const handleSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    if (busy) return
    if (password.length < MIN_PASSWORD_LENGTH) {
      setNotice({ tone: 'error', text: `비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상으로 만들어 주세요.` })
      return
    }
    if (password !== passwordConfirm) {
      setNotice({ tone: 'error', text: '비밀번호가 서로 달라요. 다시 확인해 주세요.' })
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      const result = await onSubmit(password)
      if (result.error) {
        setNotice({ tone: 'error', text: result.error })
        return
      }
      setPassword('')
      setPasswordConfirm('')
      onSuccess(mode)
    } catch (err) {
      console.warn('[코코플레이스] 비밀번호 변경 실패:', err)
      setNotice({ tone: 'error', text: '비밀번호를 변경하지 못했어요. 잠시 후 다시 시도해 주세요.' })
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
        className="modal-sheet password-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-password-title"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title modal-title--icon" id="change-password-title">
            <KeyIcon size={18} />
            {isRecovery ? '새 비밀번호 설정' : '비밀번호 변경'}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기" disabled={busy}>
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="modal-body login-body">
          <p className="modal-desc">
            {isRecovery
              ? '비밀번호 찾기 메일의 링크로 들어왔어요. 앞으로 사용할 새 비밀번호를 정해 주세요.'
              : '새로 사용할 비밀번호를 입력해 주세요. 비밀번호는 6자 이상이어야 해요.'}
          </p>

          <form className="login-form" onSubmit={handleSubmit} noValidate>
            <div className="login-field">
              <label className="field-label" htmlFor="change-password-new">
                새 비밀번호 <span className="field-hint-inline">6자 이상</span>
              </label>
              <div className="login-input-wrap">
                <input
                  id="change-password-new"
                  className="login-input login-input--with-eye"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="새 비밀번호 (6자 이상)"
                  aria-label="새 비밀번호"
                  value={password}
                  onChange={(ev) => {
                    setPassword(ev.target.value)
                    if (notice?.tone === 'error') setNotice(null)
                  }}
                  disabled={busy}
                />
                <button
                  type="button"
                  className="login-eye-btn"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                  disabled={busy}
                >
                  {showPassword ? '숨기기' : '보기'}
                </button>
              </div>
            </div>

            <div className="login-field">
              <label className="field-label" htmlFor="change-password-confirm">
                새 비밀번호 확인
              </label>
              <input
                id="change-password-confirm"
                className="login-input"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="새 비밀번호를 한 번 더 입력"
                aria-label="새 비밀번호 확인"
                value={passwordConfirm}
                onChange={(ev) => {
                  setPasswordConfirm(ev.target.value)
                  if (notice?.tone === 'error') setNotice(null)
                }}
                disabled={busy}
              />
            </div>

            <button
              type="submit"
              className="login-submit-btn"
              disabled={busy || password.length === 0 || passwordConfirm.length === 0}
            >
              {busy ? '변경 중…' : isRecovery ? '새 비밀번호 저장' : '비밀번호 변경'}
            </button>
          </form>

          {notice && (
            <p
              className={`login-notice login-notice--${notice.tone}`}
              role={notice.tone === 'error' ? 'alert' : 'status'}
              aria-live="polite"
            >
              {notice.text}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
