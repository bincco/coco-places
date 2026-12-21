import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import type { LegalTab } from './LegalModal'
import { CloseIcon } from './Icons'

/** 로그인 함수들이 돌려주는 결과 — error 가 없으면 성공 */
export interface LoginActionResult {
  error: string | null
  /** 회원가입은 성공했지만 이메일 확인 메일을 눌러야 로그인되는 경우 true (이메일 확인 설정이 켜져 있을 때만) */
  needsEmailConfirmation?: boolean
}

interface LoginModalProps {
  open: boolean
  onClose: () => void
  /** 코코플레이스 아이디 로그인 — supabase.auth.signInWithPassword */
  onEmailLogin: (email: string, password: string) => Promise<LoginActionResult>
  /** 코코플레이스 아이디 회원가입 — supabase.auth.signUp (Confirm email OFF 라 가입 즉시 세션이 생긴다) */
  onEmailSignUp: (email: string, password: string) => Promise<LoginActionResult>
  /** 비밀번호 찾기 — supabase.auth.resetPasswordForEmail(email, { redirectTo }) */
  onPasswordReset: (email: string) => Promise<LoginActionResult>
  /** 개인정보처리방침 / 이용약관 모달 열기 */
  onOpenLegal?: (tab: LegalTab) => void
  /** 그 위에 다른 모달(약관 등)이 열려 있을 때는 Esc·배경 클릭으로 닫지 않는다 */
  suspended?: boolean
  /** 초대 링크(?join=CODE)로 들어와 로그인 전일 때 안내 문구 */
  inviteNotice?: string | null
}

type PasswordMode = 'login' | 'signup' | 'reset'
type BusyKind = 'email' | 'signup' | 'reset' | null

interface Notice {
  tone: 'info' | 'error' | 'ok'
  text: string
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MIN_PASSWORD_LENGTH = 6

/** 로그인 창 위쪽 — 폴라로이드 카드 3장이 겹쳐 있는 일러스트 (음식점 · 카페 · 전시·문화) */
function LoginIllustration() {
  return (
    <svg className="login-illustration" viewBox="0 0 360 236" role="img" aria-label="폴라로이드 카드 세 장">
      <defs>
        <filter id="login-card-shadow" x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="8" stdDeviation="9" floodColor="#2D241E" floodOpacity="0.14" />
        </filter>
        <clipPath id="login-badge-clip">
          <rect x="152" y="150" width="56" height="56" rx="18" />
        </clipPath>
      </defs>

      {/* 왼쪽 카드 — 카페 (초록) */}
      <g transform="rotate(-13 84 124)" filter="url(#login-card-shadow)">
        <rect x="18" y="46" width="132" height="158" rx="16" fill="var(--login-card, #FFFFFF)" />
        <rect x="28" y="56" width="112" height="94" rx="10" fill="#DCEDDD" />
        <ellipse cx="84" cy="133" rx="36" ry="8" fill="#C2DBC5" />
        <path d="M64 90h34v20a17 17 0 0 1-34 0V90Z" fill="#FFFFFF" />
        <path d="M98 96h7a8 8 0 0 1 0 16h-7" fill="none" stroke="#FFFFFF" strokeWidth="6" />
        <ellipse cx="81" cy="90" rx="17" ry="4.5" fill="#8A5A3C" />
        <rect x="36" y="162" width="72" height="9" rx="4.5" fill="#EFE7DD" />
        <rect x="36" y="179" width="46" height="9" rx="4.5" fill="#EFE7DD" />
      </g>

      {/* 오른쪽 카드 — 전시·문화 (라벤더) */}
      <g transform="rotate(13 276 124)" filter="url(#login-card-shadow)">
        <rect x="210" y="46" width="132" height="158" rx="16" fill="var(--login-card, #FFFFFF)" />
        <rect x="220" y="56" width="112" height="94" rx="10" fill="#E3DDF7" />
        <rect x="240" y="72" width="30" height="60" rx="5" fill="#8E79C4" />
        <rect x="279" y="72" width="34" height="27" rx="5" fill="#B3A3DB" />
        <rect x="279" y="105" width="34" height="27" rx="5" fill="#B3A3DB" />
        <rect x="228" y="162" width="72" height="9" rx="4.5" fill="#EFE7DD" />
        <rect x="228" y="179" width="46" height="9" rx="4.5" fill="#EFE7DD" />
      </g>

      {/* 가운데 카드 — 베이커리 (크림) */}
      <g filter="url(#login-card-shadow)">
        <rect x="114" y="20" width="132" height="178" rx="18" fill="var(--login-card, #FFFFFF)" />
        <rect x="124" y="30" width="112" height="104" rx="12" fill="#F4E4CF" />
        <ellipse cx="180" cy="121" rx="42" ry="8" fill="#FBF7F1" />
        <path d="M150 108c0-19 13-34 30-34s30 15 30 34c0 4-4 7-9 7h-42c-5 0-9-3-9-7Z" fill="#C58B52" />
        <path d="M163 84c4-4 9-6 15-6" stroke="#E3B98E" strokeWidth="4" fill="none" strokeLinecap="round" />
        <path d="M168 64c1-5 4-6 4-11M190 64c1-5 4-6 4-11" stroke="#B98A5E" strokeWidth="3.5" fill="none" strokeLinecap="round" />
        <rect x="124" y="150" width="78" height="9" rx="4.5" fill="#EFE7DD" />
        <rect x="124" y="167" width="54" height="9" rx="4.5" fill="#EFE7DD" />
      </g>

      {/* 코랄 앱 아이콘 배지 */}
      <g filter="url(#login-card-shadow)">
        <image
          href="/icon-192.png?v=2"
          x="152"
          y="150"
          width="56"
          height="56"
          preserveAspectRatio="xMidYMid slice"
          clipPath="url(#login-badge-clip)"
        />
      </g>
    </svg>
  )
}

export function LoginModal({
  open,
  onClose,
  onEmailLogin,
  onEmailSignUp,
  onPasswordReset,
  onOpenLegal,
  suspended = false,
  inviteNotice = null,
}: LoginModalProps) {
  // iOS Safari 뒷페이지 스크롤 완전 잠금
  useBodyScrollLock(open)
  const sheetRef = useRef<HTMLDivElement | null>(null)
  // 헤더·그랩 핸들(또는 맨 위 본문)에서 아래로 쓸어내리면 닫기
  useSwipeToDismiss(sheetRef, open, onClose)
  // iOS 키보드가 올라와도 입력칸이 가려지지 않게 보이는 영역에 맞춘다 (+ 포커스 시 입력칸을 가운데로)
  useVisualViewportFit(open, sheetRef)

  // 이메일·비밀번호 로그인 ↔ 새 계정 만들기(회원가입)
  const [passwordMode, setPasswordMode] = useState<PasswordMode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  const [busy, setBusy] = useState<BusyKind>(null)
  const [notice, setNotice] = useState<Notice | null>(null)

  // 열릴 때마다 처음 화면(이메일·비밀번호 로그인)으로 초기화 — 화면에 그리기 전에 동기화해 이전 상태가 번쩍이지 않게 한다
  useLayoutEffect(() => {
    if (!open) return
    setPasswordMode('login')
    setEmail('')
    setPassword('')
    setPasswordConfirm('')
    setShowPassword(false)
    setBusy(null)
    setNotice(null)
  }, [open])

  // Esc 로 닫기 (위에 약관 모달이 겹쳐 열려 있으면 닫지 않는다)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !suspended) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, suspended, onClose])

  if (!open) return null

  const switchPasswordMode = (next: PasswordMode) => {
    if (busy !== null) return
    setNotice(null)
    setPassword('')
    setPasswordConfirm('')
    setShowPassword(false)
    setPasswordMode(next)
  }

  // ---------- 이메일·비밀번호 로그인 / 회원가입 ----------
  const handlePasswordSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    if (busy !== null) return
    const trimmedEmail = email.trim()
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setNotice({ tone: 'error', text: '이메일 주소를 정확히 입력해 주세요.' })
      return
    }
    if (passwordMode === 'reset') {
      setBusy('reset')
      setNotice(null)
      try {
        const result = await onPasswordReset(trimmedEmail)
        if (result.error) {
          setNotice({ tone: 'error', text: result.error })
          return
        }
        // 가입 여부와 관계없이 같은 안내를 보여 준다 (가입된 이메일인지 노출하지 않기 위해)
        setNotice({
          tone: 'ok',
          text: `${trimmedEmail} 로 비밀번호 재설정 메일을 보냈어요. 받은편지함(스팸함 포함)에서 메일의 링크를 누른 뒤 새 비밀번호를 정해 주세요.`,
        })
      } catch (err) {
        console.warn('[코코플레이스] 비밀번호 재설정 메일 요청 실패:', err)
        setNotice({ tone: 'error', text: '메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.' })
      } finally {
        setBusy(null)
      }
      return
    }
    if (passwordMode === 'signup') {
      if (password.length < MIN_PASSWORD_LENGTH) {
        setNotice({ tone: 'error', text: `비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상으로 만들어 주세요.` })
        return
      }
      if (password !== passwordConfirm) {
        setNotice({ tone: 'error', text: '비밀번호가 서로 달라요. 다시 확인해 주세요.' })
        return
      }
      setBusy('signup')
      setNotice(null)
      try {
        const result = await onEmailSignUp(trimmedEmail, password)
        if (result.error) {
          setNotice({ tone: 'error', text: result.error })
          return
        }
        if (result.needsEmailConfirmation) {
          // 이메일 확인 설정이 켜져 있는 경우에만: Supabase 가 보낸 가입 확인 메일을 눌러야 로그인된다
          setNotice({
            tone: 'ok',
            text: `${trimmedEmail} 로 가입 확인 메일을 보냈어요. 메일함(스팸함 포함)에서 확인 메일의 링크를 누른 뒤 로그인해 주세요.`,
          })
          setPassword('')
          setPasswordConfirm('')
          setPasswordMode('login')
          return
        }
        // Confirm email OFF — 세션이 바로 생겨 App 의 authUser 가 바뀌면서 모달이 닫힌다
        setNotice({ tone: 'ok', text: '새 계정을 만들었어요! 바로 로그인됐어요.' })
      } catch (err) {
        console.warn('[코코플레이스] 회원가입 실패:', err)
        setNotice({ tone: 'error', text: '회원가입에 실패했어요. 잠시 후 다시 시도해 주세요.' })
      } finally {
        setBusy(null)
      }
      return
    }

    // 로그인
    if (!password) {
      setNotice({ tone: 'error', text: '비밀번호를 입력해 주세요.' })
      return
    }
    setBusy('email')
    setNotice(null)
    try {
      const result = await onEmailLogin(trimmedEmail, password)
      if (result.error) {
        setNotice({ tone: 'error', text: result.error })
        return
      }
      // 성공하면 onAuthStateChange 가 세션을 반영하고 App 이 모달을 닫는다
      setNotice({ tone: 'ok', text: '로그인했어요!' })
    } catch (err) {
      console.warn('[코코플레이스] 이메일 로그인 실패:', err)
      setNotice({ tone: 'error', text: '로그인에 실패했어요. 잠시 후 다시 시도해 주세요.' })
    } finally {
      setBusy(null)
    }
  }

  const isSignup = passwordMode === 'signup'
  const isReset = passwordMode === 'reset'

  const heroTitle = isReset ? (
    <>
      비밀번호를 잊으셨나요?
      <br />
      메일로 새 비밀번호를 정해요
    </>
  ) : isSignup ? (
    <>
      새 계정을 만들고
      <br />
      장소를 한곳에 모아두세요
    </>
  ) : (
    <>
      내가 찾은 장소를
      <br />
      한곳에 모아두세요
    </>
  )

  const heroSub = isReset
    ? '가입한 이메일 주소를 입력하면 새 비밀번호를 정할 수 있는 링크를 메일로 보내 드려요.'
    : isSignup
      ? '이메일과 비밀번호로 계정을 만들면 바로 로그인돼요'
      : '로그인하면 어느 기기에서든 저장한 장소가 그대로 이어져요'

  return (
    <div
      className="modal-backdrop open"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && busy === null && !suspended && onClose()}
    >
      <div
        className="modal-sheet login-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-title"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <button type="button" className="icon-btn login-close-btn" onClick={onClose} aria-label="닫기">
          <CloseIcon size={15} />
        </button>

        <div className="modal-body login-body">
          <div className="login-hero">
            <LoginIllustration />
            <h2 className="login-hero-title" id="login-title">
              {heroTitle}
            </h2>
            <p className="modal-desc login-hero-sub">{heroSub}</p>
          </div>

          {inviteNotice && (
            <p className="login-notice login-notice--info" role="status" data-testid="login-invite-notice">
              {inviteNotice}
            </p>
          )}

          <form className="login-form" onSubmit={handlePasswordSubmit} noValidate>
            <div className="login-field">
              <label className="field-label" htmlFor="login-email">
                이메일
              </label>
              <input
                id="login-email"
                className="login-input"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="이메일 주소 (코코플레이스 아이디)"
                aria-label="이메일 주소"
                value={email}
                onChange={(ev) => {
                  setEmail(ev.target.value)
                  if (notice?.tone === 'error') setNotice(null)
                }}
                disabled={busy !== null}
              />
            </div>

            {isSignup && (
              <p className="login-hint login-email-hint" data-testid="signup-email-hint">
                이메일에 오타가 있으면 나중에 비밀번호를 찾을 수 없으니 정확히 입력해 주세요.
              </p>
            )}

            {!isReset && (
              <div className="login-field">
                <div className="login-label-row">
                  <label className="field-label" htmlFor="login-password">
                    비밀번호
                    {isSignup && <span className="field-hint-inline">6자 이상</span>}
                  </label>
                  {!isSignup && (
                    <button
                      type="button"
                      className="login-link login-link--inline"
                      onClick={() => switchPasswordMode('reset')}
                      disabled={busy !== null}
                    >
                      비밀번호를 잊으셨나요?
                    </button>
                  )}
                </div>
                <div className="login-input-wrap">
                  <input
                    id="login-password"
                    className="login-input login-input--with-eye"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isSignup ? 'new-password' : 'current-password'}
                    placeholder={isSignup ? '새 비밀번호 (6자 이상)' : '비밀번호'}
                    aria-label="비밀번호"
                    value={password}
                    onChange={(ev) => {
                      setPassword(ev.target.value)
                      if (notice?.tone === 'error') setNotice(null)
                    }}
                    disabled={busy !== null}
                  />
                  <button
                    type="button"
                    className="login-eye-btn"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                    disabled={busy !== null}
                  >
                    {showPassword ? '숨기기' : '보기'}
                  </button>
                </div>
              </div>
            )}

            {isSignup && (
              <>
                <div className="login-field">
                  <label className="field-label" htmlFor="login-password-confirm">
                    비밀번호 확인
                  </label>
                  <input
                    id="login-password-confirm"
                    className="login-input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="비밀번호를 한 번 더 입력"
                    aria-label="비밀번호 확인"
                    value={passwordConfirm}
                    onChange={(ev) => {
                      setPasswordConfirm(ev.target.value)
                      if (notice?.tone === 'error') setNotice(null)
                    }}
                    disabled={busy !== null}
                  />
                </div>
                <p className="login-hint">가입하기를 누르면 확인 메일 없이 바로 로그인돼요.</p>
              </>
            )}

            {isReset && (
              <p className="login-hint">
                메일의 링크를 누르면 이 화면으로 돌아와 새 비밀번호를 정할 수 있어요. 메일이 보이지 않으면 스팸함도
                확인해 주세요.
              </p>
            )}

            {notice && (
              <p
                className={`login-notice login-notice--${notice.tone}`}
                role={notice.tone === 'error' ? 'alert' : 'status'}
                aria-live="polite"
              >
                {notice.text}
              </p>
            )}

            <button
              type="submit"
              className="login-submit-btn"
              disabled={busy !== null || email.trim().length === 0 || (!isReset && password.length === 0)}
            >
              {busy === 'email'
                ? '로그인 중…'
                : busy === 'signup'
                  ? '가입 중…'
                  : busy === 'reset'
                    ? '메일 보내는 중…'
                    : isReset
                      ? '재설정 메일 받기'
                      : isSignup
                        ? '가입하기'
                        : '로그인'}
            </button>

            {isSignup ? (
              <div className="login-switch-row">
                <span>이미 계정이 있으세요?</span>
                <button
                  type="button"
                  className="login-link login-link--strong"
                  onClick={() => switchPasswordMode('login')}
                  disabled={busy !== null}
                >
                  로그인
                </button>
              </div>
            ) : isReset ? (
              <div className="login-switch-row">
                <span>비밀번호가 기억나셨나요?</span>
                <button
                  type="button"
                  className="login-link login-link--strong"
                  onClick={() => switchPasswordMode('login')}
                  disabled={busy !== null}
                >
                  로그인
                </button>
              </div>
            ) : (
              <div className="login-switch-row">
                <span>처음이신가요?</span>
                <button
                  type="button"
                  className="login-link login-link--strong"
                  onClick={() => switchPasswordMode('signup')}
                  disabled={busy !== null}
                >
                  회원가입
                </button>
              </div>
            )}
          </form>

          <div className="login-legal-links">
            <button type="button" className="login-link" onClick={() => onOpenLegal?.('privacy')}>
              개인정보처리방침
            </button>
            <span className="login-legal-dot" aria-hidden="true">
              ·
            </span>
            <button type="button" className="login-link" onClick={() => onOpenLegal?.('terms')}>
              이용약관
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
