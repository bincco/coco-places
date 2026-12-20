import { useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import type { SyncStatus } from '../lib/placeSync'
import type { ResolvedTheme, ThemeMode } from '../lib/theme'
import type { LegalTab } from './LegalModal'
import { ThemeQuickToggle, ThemeSegmented } from './ThemeControl'

interface TopBarProps {
  pathname: string
  navigate: (to: string) => void
  /** Supabase 환경변수가 설정돼 있을 때만 계정/동기화 버튼을 보여 준다 */
  isSupabaseConfigured?: boolean
  user?: User | null
  syncStatus?: SyncStatus
  /** 화면 모드 (기기 설정 · 라이트 · 다크) */
  themeMode: ThemeMode
  resolvedTheme: ResolvedTheme
  onThemeChange: (mode: ThemeMode) => void
  /** 헤더의 해/달 아이콘 빠른 전환 (라이트 ↔ 다크) */
  onToggleTheme: () => void
  /** 데스크톱 전용 「+ 장소 담기」 버튼 */
  onAdd?: () => void
  /** 로그인 버튼을 누르면 로그인 모달(LoginModal)을 연다 */
  onLogin?: () => void
  onLogout?: () => void
  onSyncNow?: () => void
  /** 계정 메뉴의 「비밀번호 변경」 → ChangePasswordModal 열기 */
  onChangePassword?: () => void
  /** 계정 메뉴의 「회원 탈퇴」 → DeleteAccountModal(확인) 열기 */
  onDeleteAccount?: () => void
  /** 계정 메뉴의 「개인정보처리방침」 / 「이용약관」 → LegalModal 열기 */
  onOpenLegal?: (tab: LegalTab) => void
}

interface GoogleMeta {
  full_name?: string
  name?: string
  avatar_url?: string
  picture?: string
}

function BrandLogo() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d="M12 2.4c-3.7 0-6.6 2.9-6.6 6.6 0 4.9 6.6 12.4 6.6 12.4s6.6-7.5 6.6-12.4c0-3.7-2.9-6.6-6.6-6.6Z"
        fill="currentColor"
      />
      <circle cx="12" cy="9" r="2.4" fill="var(--accent-contrast, #fff)" />
    </svg>
  )
}

export function TopBar({
  pathname,
  navigate,
  isSupabaseConfigured = false,
  user = null,
  syncStatus = 'idle',
  themeMode,
  resolvedTheme,
  onThemeChange,
  onToggleTheme,
  onAdd,
  onLogin,
  onLogout,
  onSyncNow,
  onChangePassword,
  onDeleteAccount,
  onOpenLegal,
}: TopBarProps) {
  const isMap = pathname === '/map'
  const [menuOpen, setMenuOpen] = useState(false)
  const accountRef = useRef<HTMLDivElement>(null)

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

  // 로그인/로그아웃으로 user 가 바뀌면 열려 있던 계정 메뉴를 정리한다
  useEffect(() => {
    setMenuOpen(false)
  }, [user])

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
          <span className="brand-logo" aria-hidden="true">
            <BrandLogo />
          </span>
          <span className="brand-title">코코플레이스</span>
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

        <div className="topbar-actions">
          <ThemeQuickToggle resolved={resolvedTheme} onToggle={onToggleTheme} />

          {onAdd && (
            <button type="button" className="topbar-add-btn" onClick={onAdd}>
              <span aria-hidden="true">+</span> 장소 담기
            </button>
          )}

          {isSupabaseConfigured && !user && (
            <div className="account-menu-wrap">
              <button
                type="button"
                className="account-btn account-btn--login"
                onClick={() => onLogin?.()}
                aria-haspopup="dialog"
                aria-label="로그인 창 열기"
                title="코코플레이스 아이디로 로그인"
              >
                <span>로그인</span>
              </button>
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
                <span className={`account-dot${syncStatus === 'error' ? ' is-error' : ''}`} aria-hidden="true" />
                <span className="account-status">{statusLabel}</span>
              </button>

              {menuOpen && (
                <div className="account-popover" role="menu" aria-label="계정 메뉴">
                  <div className="account-popover-head">
                    <strong className="account-popover-name">{displayName || '내 계정'}</strong>
                    {user.email && user.email !== displayName && (
                      <span className="account-popover-email">{user.email}</span>
                    )}
                  </div>
                  <p className="account-popover-note">이 계정의 클라우드에 장소가 저장돼요.</p>

                  <div className="account-popover-theme">
                    <span className="account-popover-theme-label">화면 모드</span>
                    <ThemeSegmented mode={themeMode} onChange={onThemeChange} name="theme-mode-popover" />
                  </div>

                  <div className="account-popover-sep" role="separator" />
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
                    className="account-popover-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false)
                      onChangePassword?.()
                    }}
                  >
                    🔑 비밀번호 변경
                  </button>
                  <div className="account-popover-sep" role="separator" />
                  <button
                    type="button"
                    className="account-popover-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false)
                      onOpenLegal?.('privacy')
                    }}
                  >
                    📄 개인정보처리방침
                  </button>
                  <button
                    type="button"
                    className="account-popover-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false)
                      onOpenLegal?.('terms')
                    }}
                  >
                    📜 이용약관
                  </button>
                  <div className="account-popover-sep" role="separator" />
                  <button
                    type="button"
                    className="account-popover-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false)
                      onLogout?.()
                    }}
                  >
                    로그아웃
                  </button>
                  <button
                    type="button"
                    className="account-popover-item account-popover-item--withdraw"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false)
                      onDeleteAccount?.()
                    }}
                  >
                    ⚠️ 회원 탈퇴
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
