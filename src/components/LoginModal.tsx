import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'

/** 로그인 함수들이 돌려주는 결과 — error 가 없으면 성공 */
export interface LoginActionResult {
  error: string | null
  /** 회원가입은 성공했지만 이메일 확인 메일을 눌러야 로그인되는 경우 true */
  needsEmailConfirmation?: boolean
}

interface LoginModalProps {
  open: boolean
  onClose: () => void
  /** 구글 OAuth 로그인 시작 — supabase.auth.signInWithOAuth({ provider: 'google' }) */
  onGoogleLogin: () => Promise<LoginActionResult>
  /** 카카오 OAuth 로그인 시작 — supabase.auth.signInWithOAuth({ provider: 'kakao' }) */
  onKakaoLogin: () => Promise<LoginActionResult>
  /** 코코플레이스 아이디 로그인 — supabase.auth.signInWithPassword */
  onEmailLogin: (email: string, password: string) => Promise<LoginActionResult>
  /** 코코플레이스 아이디 회원가입 — supabase.auth.signUp */
  onEmailSignUp: (email: string, password: string) => Promise<LoginActionResult>
  /** 이메일 6자리 코드(OTP) 발송 — supabase.auth.signInWithOtp */
  onSendOtpCode: (email: string) => Promise<LoginActionResult>
  /** 이메일 6자리 코드 확인 로그인 — supabase.auth.verifyOtp */
  onVerifyOtpCode: (email: string, token: string) => Promise<LoginActionResult>
  /** 네이버 로그인 시작 주소 — 기본 `/api/naver-auth?action=login` 으로 이동한다 */
  naverLoginUrl?: string
}

type LoginMode = 'password' | 'code'
type PasswordMode = 'login' | 'signup'
type BusyKind = 'google' | 'kakao' | 'naver' | 'email' | 'signup' | 'send' | 'verify' | null

interface Notice {
  tone: 'info' | 'error' | 'ok'
  text: string
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MIN_PASSWORD_LENGTH = 6

export function LoginModal({
  open,
  onClose,
  onGoogleLogin,
  onKakaoLogin,
  onEmailLogin,
  onEmailSignUp,
  onSendOtpCode,
  onVerifyOtpCode,
  naverLoginUrl = '/api/naver-auth?action=login',
}: LoginModalProps) {
  // iOS Safari 뒷페이지 스크롤 완전 잠금
  useBodyScrollLock(open)
  const sheetRef = useRef<HTMLDivElement | null>(null)
  // 헤더·그랩 핸들(또는 맨 위 본문)에서 아래로 쓸어내리면 닫기
  useSwipeToDismiss(sheetRef, open, onClose)

  // 이메일 영역: 이메일·비밀번호(로그인/회원가입) ↔ 이메일 6자리 코드
  const [mode, setMode] = useState<LoginMode>('password')
  const [passwordMode, setPasswordMode] = useState<PasswordMode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  // 이메일 6자리 코드(OTP) 로그인 상태
  const [otpEmail, setOtpEmail] = useState('')
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null)
  const [otpCode, setOtpCode] = useState('')

  const [busy, setBusy] = useState<BusyKind>(null)
  const [notice, setNotice] = useState<Notice | null>(null)

  // 열릴 때마다 처음 화면(이메일·비밀번호 로그인)으로 초기화
  useEffect(() => {
    if (!open) return
    setMode('password')
    setPasswordMode('login')
    setEmail('')
    setPassword('')
    setPasswordConfirm('')
    setShowPassword(false)
    setOtpEmail('')
    setOtpSentTo(null)
    setOtpCode('')
    setBusy(null)
    setNotice(null)
  }, [open])

  // Esc 로 닫기
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // 소셜 로그인으로 다른 페이지에 갔다가 뒤로 오기(bfcache)하면 버튼이 잠긴 채 남지 않게 푼다
  useEffect(() => {
    if (!open) return
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) setBusy(null)
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [open])

  if (!open) return null

  const switchMode = (next: LoginMode) => {
    if (busy !== null) return
    setNotice(null)
    if (next === 'code' && !otpEmail.trim() && email.trim()) setOtpEmail(email.trim())
    setMode(next)
  }

  const switchPasswordMode = (next: PasswordMode) => {
    if (busy !== null) return
    setNotice(null)
    setPassword('')
    setPasswordConfirm('')
    setShowPassword(false)
    setPasswordMode(next)
  }

  // ---------- 소셜 로그인 ----------
  const handleGoogle = async () => {
    if (busy !== null) return
    setBusy('google')
    setNotice(null)
    try {
      const { error } = await onGoogleLogin()
      if (error) {
        setNotice({ tone: 'error', text: `Google 로그인을 시작하지 못했어요. ${error}` })
        setBusy(null)
      }
      // 성공하면 Google 동의 화면으로 이동하므로 busy 를 유지한다
    } catch (err) {
      console.warn('[코코플레이스] Google 로그인 시작 실패:', err)
      setNotice({ tone: 'error', text: 'Google 로그인을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.' })
      setBusy(null)
    }
  }

  const handleKakao = async () => {
    if (busy !== null) return
    setBusy('kakao')
    setNotice(null)
    try {
      const { error } = await onKakaoLogin()
      if (error) {
        setNotice({ tone: 'error', text: `카카오 로그인을 시작하지 못했어요. ${error}` })
        setBusy(null)
      }
    } catch (err) {
      console.warn('[코코플레이스] 카카오 로그인 시작 실패:', err)
      setNotice({ tone: 'error', text: '카카오 로그인을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.' })
      setBusy(null)
    }
  }

  const handleNaver = () => {
    if (busy !== null) return
    setBusy('naver')
    setNotice(null)
    // 서버리스 함수(/api/naver-auth?action=login)가 네이버 동의 화면으로 보내 준다
    window.location.assign(naverLoginUrl)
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
          // 세션이 아직 없으면 Supabase 가 보낸 가입 확인 메일을 눌러야 로그인된다
          setNotice({
            tone: 'ok',
            text: `${trimmedEmail} 로 가입 확인 메일을 보냈어요. 메일함(스팸함 포함)에서 확인 메일의 링크를 누른 뒤 로그인해 주세요.`,
          })
          setPassword('')
          setPasswordConfirm('')
          setPasswordMode('login')
          return
        }
        // 세션이 바로 생기면 App 의 authUser 가 바뀌면서 모달이 닫힌다
        setNotice({ tone: 'ok', text: '새 계정을 만들었어요!' })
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

  // ---------- 이메일 6자리 코드(OTP) 로그인 ----------
  const emailForOtp = otpSentTo ?? otpEmail.trim()

  const requestOtp = async (targetEmail: string, resend = false) => {
    setBusy('send')
    setNotice(null)
    try {
      const { error } = await onSendOtpCode(targetEmail)
      if (error) {
        setNotice({ tone: 'error', text: `코드를 보내지 못했어요: ${error}` })
        return
      }
      setOtpSentTo(targetEmail)
      setOtpCode('')
      setNotice({
        tone: 'ok',
        text: resend
          ? '6자리 코드를 다시 보냈어요. 메일함(스팸함 포함)을 확인해 주세요.'
          : '6자리 코드를 보냈어요. 메일함(스팸함 포함)을 확인해 주세요.',
      })
    } catch (err) {
      console.warn('[코코플레이스] 이메일 코드 발송 실패:', err)
      setNotice({ tone: 'error', text: '코드를 보내지 못했어요. 잠시 후 다시 시도해 주세요.' })
    } finally {
      setBusy(null)
    }
  }

  const handleSendOtp = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    if (busy !== null) return
    const target = otpEmail.trim()
    if (!EMAIL_PATTERN.test(target)) {
      setNotice({ tone: 'error', text: '이메일 주소를 정확히 입력해 주세요.' })
      return
    }
    void requestOtp(target)
  }

  const handleResendOtp = () => {
    if (busy !== null || !otpSentTo) return
    void requestOtp(otpSentTo, true)
  }

  const handleVerifyOtp = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    if (busy !== null || !otpSentTo) return
    if (otpCode.length !== 6) {
      setNotice({ tone: 'error', text: '메일로 받은 6자리 숫자를 입력해 주세요.' })
      return
    }
    setBusy('verify')
    setNotice(null)
    try {
      const { error } = await onVerifyOtpCode(otpSentTo, otpCode)
      if (error) {
        setNotice({ tone: 'error', text: `코드를 확인하지 못했어요: ${error}` })
        return
      }
      // 성공하면 onAuthStateChange 가 세션을 반영하고 App 이 모달을 닫는다
      setNotice({ tone: 'ok', text: '로그인했어요!' })
    } catch (err) {
      console.warn('[코코플레이스] 이메일 코드 확인 실패:', err)
      setNotice({ tone: 'error', text: '코드를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.' })
    } finally {
      setBusy(null)
    }
  }

  const isSignup = passwordMode === 'signup'

  return (
    <div
      className="modal-backdrop open"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && busy === null && onClose()}
    >
      <div
        className="modal-sheet login-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-title"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title" id="login-title">
            🔐 코코플레이스 로그인
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
            ✕
          </button>
        </div>

        <div className="modal-body login-body">
          <p className="modal-desc">
            로그인하면 여러 기기에서 장소를 함께 보고 클라우드에 저장할 수 있어요.
          </p>

          {/* ---------- 소셜 로그인 3종 ---------- */}
          <div className="login-social" role="group" aria-label="소셜 로그인">
            <button
              type="button"
              className="login-social-btn login-social-btn--google"
              onClick={() => void handleGoogle()}
              disabled={busy !== null}
            >
              <span className="login-social-mark login-social-mark--google" aria-hidden="true">
                G
              </span>
              <span>{busy === 'google' ? 'Google 연결 중…' : 'Google로 계속하기'}</span>
            </button>
            <button
              type="button"
              className="login-social-btn login-social-btn--kakao"
              onClick={() => void handleKakao()}
              disabled={busy !== null}
            >
              <span className="login-social-mark login-social-mark--kakao" aria-hidden="true">
                K
              </span>
              <span>{busy === 'kakao' ? '카카오 연결 중…' : '카카오로 계속하기'}</span>
            </button>
            <button
              type="button"
              className="login-social-btn login-social-btn--naver"
              onClick={handleNaver}
              disabled={busy !== null}
            >
              <span className="login-social-mark login-social-mark--naver" aria-hidden="true">
                N
              </span>
              <span>{busy === 'naver' ? '네이버로 이동 중…' : '네이버로 계속하기'}</span>
            </button>
          </div>

          <div className="login-divider" role="separator">
            <span>또는 코코플레이스 계정</span>
          </div>

          {/* ---------- 이메일·비밀번호 ↔ 이메일 6자리 코드 ---------- */}
          <div className="segmented login-tabs" role="tablist" aria-label="이메일 로그인 방식">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'password'}
              className={`seg-btn${mode === 'password' ? ' active' : ''}`}
              onClick={() => switchMode('password')}
              disabled={busy !== null}
            >
              이메일·비밀번호
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'code'}
              className={`seg-btn${mode === 'code' ? ' active' : ''}`}
              onClick={() => switchMode('code')}
              disabled={busy !== null}
            >
              이메일 6자리 코드
            </button>
          </div>

          {mode === 'password' ? (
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

              <div className="login-field">
                <label className="field-label" htmlFor="login-password">
                  비밀번호
                  {isSignup && <span className="field-hint-inline">6자 이상</span>}
                </label>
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

              {isSignup && (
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
              )}

              <button
                type="submit"
                className="login-submit-btn"
                disabled={busy !== null || email.trim().length === 0 || password.length === 0}
              >
                {busy === 'email'
                  ? '로그인 중…'
                  : busy === 'signup'
                    ? '가입 중…'
                    : isSignup
                      ? '가입하기'
                      : '로그인'}
              </button>

              {isSignup ? (
                <div className="login-switch-row">
                  <span>이미 계정이 있으세요?</span>
                  <button
                    type="button"
                    className="login-link"
                    onClick={() => switchPasswordMode('login')}
                    disabled={busy !== null}
                  >
                    로그인하기
                  </button>
                </div>
              ) : (
                <div className="login-switch-row">
                  <span>아직 계정이 없으세요?</span>
                  <button
                    type="button"
                    className="login-link"
                    onClick={() => switchPasswordMode('signup')}
                    disabled={busy !== null}
                  >
                    새 계정 만들기
                  </button>
                </div>
              )}

              {!isSignup && (
                <button
                  type="button"
                  className="login-link login-link--center"
                  onClick={() => switchMode('code')}
                  disabled={busy !== null}
                >
                  비밀번호 없이 6자리 코드로 로그인
                </button>
              )}
            </form>
          ) : (
            <div className="login-form">
              <p className="login-hint">
                앱을 나가지 않고 메일로 받은 6자리 숫자로 바로 로그인해요. 처음 쓰는 이메일이면 그 이메일로
                계정이 만들어져요.
              </p>

              {otpSentTo === null ? (
                <form className="login-form" onSubmit={handleSendOtp} noValidate>
                  <div className="login-field">
                    <label className="field-label" htmlFor="login-otp-email">
                      이메일
                    </label>
                    <input
                      id="login-otp-email"
                      className="login-input"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="이메일 주소"
                      aria-label="이메일 주소"
                      value={otpEmail}
                      onChange={(ev) => {
                        setOtpEmail(ev.target.value)
                        if (notice?.tone === 'error') setNotice(null)
                      }}
                      disabled={busy !== null}
                    />
                  </div>
                  <button
                    type="submit"
                    className="login-submit-btn"
                    disabled={busy !== null || otpEmail.trim().length === 0}
                  >
                    {busy === 'send' ? '보내는 중…' : '인증 코드 받기'}
                  </button>
                </form>
              ) : (
                <form className="login-form" onSubmit={handleVerifyOtp} noValidate>
                  <p className="login-sent" aria-live="polite">
                    <strong>{otpSentTo}</strong> 로 6자리 코드를 보냈어요.
                  </p>
                  <div className="login-field">
                    <label className="field-label" htmlFor="login-otp-code">
                      6자리 인증 코드
                    </label>
                    <input
                      id="login-otp-code"
                      className="login-input login-code-input"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      autoComplete="one-time-code"
                      placeholder="000000"
                      aria-label="6자리 인증 코드"
                      value={otpCode}
                      onChange={(ev) => {
                        setOtpCode(ev.target.value.replace(/\D/g, '').slice(0, 6))
                        if (notice?.tone === 'error') setNotice(null)
                      }}
                      disabled={busy !== null}
                    />
                  </div>
                  <button
                    type="submit"
                    className="login-submit-btn"
                    disabled={busy !== null || otpCode.length !== 6}
                  >
                    {busy === 'verify' ? '확인 중…' : '확인'}
                  </button>
                  <div className="login-links">
                    <button
                      type="button"
                      className="login-link"
                      onClick={handleResendOtp}
                      disabled={busy !== null}
                    >
                      {busy === 'send' ? '다시 보내는 중…' : '다시 보내기'}
                    </button>
                    <button
                      type="button"
                      className="login-link"
                      onClick={() => {
                        setOtpSentTo(null)
                        setOtpCode('')
                        setNotice(null)
                        setOtpEmail(emailForOtp)
                      }}
                      disabled={busy !== null}
                    >
                      이메일 바꾸기
                    </button>
                  </div>
                </form>
              )}

              <button
                type="button"
                className="login-link login-link--center"
                onClick={() => switchMode('password')}
                disabled={busy !== null}
              >
                이메일·비밀번호로 로그인
              </button>
            </div>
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
        </div>
      </div>
    </div>
  )
}
