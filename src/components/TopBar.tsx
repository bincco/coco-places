import { useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import type { SyncStatus } from '../lib/placeSync'

interface TopBarProps {
  pathname: string
  navigate: (to: string) => void
  count: number
  /** Supabase 환경변수가 설정돼 있을 때만 계정/동기화 버튼을 보여 준다 */
  isSupabaseConfigured?: boolean
  user?: User | null
  syncStatus?: SyncStatus
  onLogin?: () => void
  onLogout?: () => void
  onSyncNow?: () => void
  /** 이메일 6자리 코드(OTP) 발송 — supabase.auth.signInWithOtp */
  onSendOtpCode?: (email: string) => Promise<{ error: string | null }>
  /** 이메일 6자리 코드 확인 로그인 — supabase.auth.verifyOtp */
  onVerifyOtpCode?: (email: string, token: string) => Promise<{ error: string | null }>
}

interface GoogleMeta {
  full_name?: string
  name?: string
  avatar_url?: string
  picture?: string
}

interface OtpNotice {
  tone: 'info' | 'error' | 'ok'
  text: string
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function TopBar({
  pathname,
  navigate,
  count,
  isSupabaseConfigured = false,
  user = null,
  syncStatus = 'idle',
  onLogin,
  onLogout,
  onSyncNow,
  onSendOtpCode,
  onVerifyOtpCode,
}: TopBarProps) {
  const isMap = pathname === '/map'
  const [menuOpen, setMenuOpen] = useState(false)
  const accountRef = useRef<HTMLDivElement>(null)

  // 이메일 6자리 코드(OTP) 로그인 상태 — 앱 밖(외부 브라우저 창)으로 나가지 않고 앱 안에서 로그인한다
  const [otpEmail, setOtpEmail] = useState('')
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null)
  const [otpCode, setOtpCode] = useState('')
  const [otpBusy, setOtpBusy] = useState<'send' | 'verify' | null>(null)
  const [otpNotice, setOtpNotice] = useState<OtpNotice | null>(null)

  // 메뉴 바깥을 누르거나 Esc 를 누르면 닫는다
  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (ev: PointerEvent) => {
      if (accountRef.current && !accountRef.current.contains(ev.target as Node)) setMenuOpen(false)
    }
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  // 로그인/로그아웃으로 user 가 바뀌면 열려 있던 메뉴와 코드 입력 상태를 정리한다
  useEffect(() => {
    setMenuOpen(false)
    if (user) {
      setOtpEmail('')
      setOtpSentTo(null)
      setOtpCode('')
      setOtpBusy(null)
      setOtpNotice(null)
    }
  }, [user])

  const emailForOtp = otpSentTo ?? otpEmail.trim()

  const requestOtp = async (email: string, resend = false) => {
    if (!onSendOtpCode) {
      setOtpNotice({ tone: 'error', text: '지금은 이메일 코드 로그인을 사용할 수 없어요.' })
      return
    }
    setOtpBusy('send')
    setOtpNotice(null)
    try {
      const { error } = await onSendOtpCode(email)
      if (error) {
        setOtpNotice({ tone: 'error', text: `코드를 보내지 못했어요: ${error}` })
        return
      }
      setOtpSentTo(email)
      setOtpCode('')
      setOtpNotice({
        tone: 'ok',
        text: resend
          ? '6자리 코드를 다시 보냈어요. 메일함(스팸함 포함)을 확인해 주세요.'
          : '6자리 코드를 보냈어요. 메일함(스팸함 포함)을 확인해 주세요.',
      })
    } catch (err) {
      console.warn('[코코플레이스] 이메일 코드 발송 실패:', err)
      setOtpNotice({ tone: 'error', text: '코드를 보내지 못했어요. 잠시 후 다시 시도해 주세요.' })
    } finally {
      setOtpBusy(null)
    }
  }

  const handleSendOtp = (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    if (otpBusy) return
    const email = otpEmail.trim()
    if (!EMAIL_PATTERN.test(email)) {
      setOtpNotice({ tone: 'error', text: '이메일 주소를 정확히 입력해 주세요.' })
      return
    }
    void requestOtp(email)
  }

  const handleResendOtp = () => {
    if (otpBusy || !otpSentTo) return
    void requestOtp(otpSentTo, true)
  }

  const handleVerifyOtp = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    if (otpBusy || !otpSentTo) return
    if (!onVerifyOtpCode) {
      setOtpNotice({ tone: 'error', text: '지금은 이메일 코드 로그인을 사용할 수 없어요.' })
      return
    }
    if (otpCode.length !== 6) {
      setOtpNotice({ tone: 'error', text: '메일로 받은 6자리 숫자를 입력해 주세요.' })
      return
    }
    setOtpBusy('verify')
    setOtpNotice(null)
    try {
      const { error } = await onVerifyOtpCode(otpSentTo, otpCode)
      if (error) {
        setOtpNotice({ tone: 'error', text: `코드를 확인하지 못했어요: ${error}` })
        return
      }
      // 성공하면 onAuthStateChange 가 세션을 반영하고 user 가 바뀌면서 메뉴가 닫힌다
      setOtpNotice({ tone: 'ok', text: '로그인했어요!' })
    } catch (err) {
      console.warn('[코코플레이스] 이메일 코드 확인 실패:', err)
      setOtpNotice({ tone: 'error', text: '코드를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.' })
    } finally {
      setOtpBusy(null)
    }
  }

  const meta = (user?.user_metadata ?? {}) as GoogleMeta
  const displayName = String(meta.full_name || meta.name || user?.email || '').trim()
  const avatarUrl = typeof meta.avatar_url === 'string' ? meta.avatar_url : typeof meta.picture === 'string' ? meta.picture : ''
  const initial = (displayName || user?.email || '?').trim().charAt(0).toUpperCase()
  const statusLabel = syncStatus === 'syncing' ? '동기화 중' : syncStatus === 'error' ? '동기화 오류' : '클라우드 연결됨'

  return (
    <header className="topbar">
      <div className="topbar-row">
        <button
          type="button"
          className="brand"
          onClick={() => navigate('/')}
          aria-label="코코플레이스 홈으로 이동"
        >
          <span className="brand-title">📍 코코플레이스</span>
          <span className="brand-count" aria-label={`장소 ${count}곳`}>
            {count}
          </span>
        </button>

        <nav className="nav-tabs" aria-label="화면 전환">
          <button
            type="button"
            className={`nav-tab${!isMap ? ' active' : ''}`}
            onClick={() => navigate('/')}
            aria-current={!isMap ? 'page' : undefined}
            aria-label="모아보기"
          >
            모아보기
          </button>
          <button
            type="button"
            className={`nav-tab${isMap ? ' active' : ''}`}
            onClick={() => navigate('/map')}
            aria-current={isMap ? 'page' : undefined}
            aria-label="포토맵"
          >
            포토맵
          </button>
        </nav>

        {isSupabaseConfigured && !user && (
          <div className="account-menu-wrap" ref={accountRef}>
            <button
              type="button"
              className="account-btn account-btn--login"
              onClick={() => setMenuOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="로그인 메뉴 열기 — 구글 또는 이메일 6자리 코드"
              title="구글 또는 이메일 6자리 코드로 로그인해 여러 기기에서 장소를 함께 보기"
            >
              <span>로그인</span>
            </button>

            {menuOpen && (
              <div className="account-popover account-popover--login" role="menu" aria-label="로그인 메뉴">
                <div className="account-popover-head">
                  <strong className="account-popover-name">코코플레이스 로그인</strong>
                </div>
                <p className="account-popover-note">여러 기기에서 장소를 함께 보려면 로그인하세요.</p>

                <button
                  type="button"
                  className="account-google-btn"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    onLogin?.()
                  }}
                >
                  <span className="account-google-mark" aria-hidden="true">
                    G
                  </span>
                  <span>구글 로그인</span>
                </button>

                <div className="account-otp-divider" role="separator">
                  <span>또는 이메일 6자리 코드</span>
                </div>

                <div className="account-otp">
                  <p className="account-otp-title">이메일 6자리 코드 로그인</p>
                  <p className="account-otp-desc">앱을 나가지 않고 메일로 받은 6자리 숫자로 바로 로그인해요.</p>

                  {otpSentTo === null ? (
                    <form className="account-otp-form" onSubmit={handleSendOtp} noValidate>
                      <input
                        className="account-otp-input"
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
                          if (otpNotice?.tone === 'error') setOtpNotice(null)
                        }}
                        disabled={otpBusy !== null}
                      />
                      <button
                        type="submit"
                        className="account-otp-btn account-otp-btn--primary"
                        disabled={otpBusy !== null || otpEmail.trim().length === 0}
                      >
                        {otpBusy === 'send' ? '보내는 중…' : '인증 코드 받기'}
                      </button>
                    </form>
                  ) : (
                    <form className="account-otp-form" onSubmit={handleVerifyOtp} noValidate>
                      <p className="account-otp-sent" aria-live="polite">
                        <strong>{otpSentTo}</strong> 로 6자리 코드를 보냈어요.
                      </p>
                      <input
                        className="account-otp-input account-otp-input--code"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={6}
                        autoComplete="one-time-code"
                        placeholder="6자리 숫자"
                        aria-label="6자리 인증 코드"
                        value={otpCode}
                        onChange={(ev) => {
                          setOtpCode(ev.target.value.replace(/\D/g, '').slice(0, 6))
                          if (otpNotice?.tone === 'error') setOtpNotice(null)
                        }}
                        disabled={otpBusy !== null}
                      />
                      <button
                        type="submit"
                        className="account-otp-btn account-otp-btn--primary"
                        disabled={otpBusy !== null || otpCode.length !== 6}
                      >
                        {otpBusy === 'verify' ? '확인 중…' : '확인'}
                      </button>
                      <div className="account-otp-links">
                        <button
                          type="button"
                          className="account-otp-link"
                          onClick={handleResendOtp}
                          disabled={otpBusy !== null}
                        >
                          {otpBusy === 'send' ? '다시 보내는 중…' : '다시 보내기'}
                        </button>
                        <button
                          type="button"
                          className="account-otp-link"
                          onClick={() => {
                            setOtpSentTo(null)
                            setOtpCode('')
                            setOtpNotice(null)
                            setOtpEmail(emailForOtp)
                          }}
                          disabled={otpBusy !== null}
                        >
                          이메일 바꾸기
                        </button>
                      </div>
                    </form>
                  )}

                  {otpNotice && (
                    <p
                      className={`account-otp-notice account-otp-notice--${otpNotice.tone}`}
                      role={otpNotice.tone === 'error' ? 'alert' : 'status'}
                    >
                      {otpNotice.text}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {isSupabaseConfigured && user && (
          <div className="account-menu-wrap" ref={accountRef}>
            <button
              type="button"
              className={`account-btn account-btn--user${syncStatus === 'syncing' ? ' is-syncing' : ''}${
                syncStatus === 'error' ? ' is-error' : ''
              }`}
              onClick={() => setMenuOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`${statusLabel} — ${displayName || '계정'} 메뉴 열기`}
              title={displayName || '계정'}
            >
              {avatarUrl ? (
                <img className="account-avatar" src={avatarUrl} alt="" referrerPolicy="no-referrer" />
              ) : (
                <span className="account-avatar account-avatar--initial" aria-hidden="true">
                  {initial}
                </span>
              )}
              <span className="account-status">{statusLabel}</span>
            </button>

            {menuOpen && (
              <div className="account-popover" role="menu" aria-label="계정 메뉴">
                <div className="account-popover-head">
                  <strong className="account-popover-name">{displayName || '구글 계정'}</strong>
                  {user.email && user.email !== displayName && (
                    <span className="account-popover-email">{user.email}</span>
                  )}
                </div>
                <p className="account-popover-note">이 계정의 클라우드에 장소가 저장돼요.</p>
                <button
                  type="button"
                  className="account-popover-item"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    onSyncNow?.()
                  }}
                >
                  🔄 지금 다시 동기화
                </button>
                <button
                  type="button"
                  className="account-popover-item account-popover-item--danger"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    onLogout?.()
                  }}
                >
                  로그아웃
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  )
}
